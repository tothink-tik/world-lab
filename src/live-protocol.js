'use strict';
// A stage starts from an immutable physical checkpoint. A rejected candidate
// never advances the accepted notebook or supplies observations to a later stage.
const LiveProtocol = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics') : LiveDynamics;
  const B = node ? require('./live-builder') : LiveBuilder;
  const S = node ? require('./live-search') : LiveSearch;
  const N = node ? require('./live-notebook') : LiveNotebook;
  const T = node ? require('./live-interventions') : LiveInterventions;
  const Planner = node ? require('./live-protocol-plan') : LiveProtocolPlan;
  const R = node ? require('./live-repair') : LiveRepair;
  const E = node ? require('./live-experience') : LiveExperience;
  const Backtrack = node ? require('./live-backtrack') : LiveBacktrack;
  const clone = structuredClone;
  const equal = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  const finite = Number.isFinite;
  const summarize = (r) =>
    Object.fromEntries(Object.entries(r.readings).map(([k, v]) => [k, v.value]));
  function materialize(g, p, ck) {
    let page,
      world,
      observer,
      action = null;
    if (!ck) {
      page = B.build(p);
      delete page.setup;
      world = page.edits[0].state;
      world.triggers = world.triggers.filter((t) => t.action !== 'pause');
      observer = clone(p);
    } else {
      const prepared = T.compile(ck, g.projection, p);
      world = T.apply(ck, prepared.cmd);
      action = prepared.cmd;
      observer = prepared.observer;
      page = N.page(p.name, world);
      page.selected = observer.bench.a;
      page.camera = B.frame(page);
    }
    if (!observer.research && g.goals.length) observer.research = { goals: g.goals, variables: [] };
    if (g.watch?.length) observer.watch = g.watch;
    const meter = B.instruments(observer, world);
    return { page, world, observer, action, meter };
  }
  function validateState(w) {
    if (
      w.bodies.some((o) => !['x', 'y', 'z', 'vx', 'vy', 'vz'].every((k) => finite(o[k]))) ||
      w.solverLimited ||
      w.eventLimit
    )
      throw Error('数值或接触求解超限，停止采用');
  }
  function* test(g, p, ck, render, counter) {
    const initial = materialize(g, p, ck),
      { page, world, observer, meter } = initial;
    const tracker = R.diagnostic(world, observer),
      total = p.values.steps;
    if (total + world.frame > 3600) throw Error('总观察时间超过3600步');
    let w = world;
    // This window is for drawing live solver states. It cannot become an
    // exported recording. Only the initial page and commands can be published.
    const view = { page, now: w, states: [], edits: new Map([[w.frame, w]]) };
    const observe = () => {
      meter.step(w);
      tracker.observe(w);
      if (render) {
        view.states[w.frame] = w;
        view.now = w;
        page.frame = page.end = w.frame;
        view.measured = meter.live();
        render(view);
      }
    };
    observe();
    for (let i = 1; i <= total; i++) {
      if (++counter.frames > 120000) throw Error('本次试算超过12万步计算预算');
      w = D.step(N.snapshot(w));
      validateState(w);
      if (w.stop && i < total) throw Error('模拟在指定时长之前停止');
      observe();
      if (render || i % 6 === 0 || i === total) yield { frame: i, total, tick: w.frame };
      if (
        g.until &&
        !g.goals.some(S.isExtreme) &&
        S.assess(g.goals, meter.live()).feasible &&
        (!g.watch?.length || g.watch.every((k) => finite(meter.live()[k]?.value))) &&
        (g.until !== 'capture' ||
          D.frameEvents(w).some((e) => e.type === 'shell' || e.type === 'h'))
      )
        break;
    }
    const r = meter.result();
    if (g.hold) r.stability = R.stability(g.goals, r.readings, r.steps, r.dt);
    r.diagnostics = tracker.stats;
    if (r.audit.runtime !== 'checked' || (!g.until && r.steps !== total))
      throw Error(r.audit.failure || '完整性复核失败');
    return { result: r, world: w, start: world, action: initial.action, observer };
  }
  function* execute(g, state, ck, policy, render, counter, context) {
    let p = clone(g.p),
      repairs = 0,
      used = 0;
    const tried = new Set();
    const revisions = [];
    state.goals = clone(g.goals);
    state.watch = g.watch || [];
    state.maxSteps = p.values.steps;
    state.metric = p.metric;
    state.variables = clone(p.research?.variables || []);
    state.notes = g.notes;
    if (g.reserve?.length) state.reserve = clone(g.reserve);
    const describe = (r, issue) => {
      const a = r ? R.assess(g, r) : null;
      return {
        round: state.rounds.length + 1,
        status: issue?.kind || 'accepted',
        cause: issue?.cause || '',
        evidence: issue?.evidence || [],
        edits: issue?.edits || [],
        reason: issue?.reason || '',
        passed: !!a?.feasible,
        measured: r ? summarize(r) : {},
        checks: a?.checks || [],
        diagnostics: r?.diagnostics || null,
      };
    };
    let baseline = null,
      candidate = null,
      accepted = null;
    for (;;) {
      const token = JSON.stringify(p);
      if (tried.has(token)) throw Error('该修正已经试过，停止重复');
      tried.add(token);
      yield { kind: 'begin', round: repairs + 1, inventory: p.parts.map((x) => D.labels[x.kind]) };
      let sample = null,
        problem = null;
      try {
        sample = yield* test(g, p, ck, render, counter);
      } catch (e) {
        problem = e;
      }
      const r = sample?.result;
      context.current = {
        p,
        g,
        result: r,
        start: sample?.start,
        world: sample?.world,
        observer: sample?.observer,
      };
      if (r && !state.original) state.original = clone(r);
      if (sample && R.assess(g, r).feasible && !g.goals.some(S.isExtreme)) {
        baseline = sample;
        candidate = p;
        state.rounds.push(describe(r, null));
        break;
      }
      const issue = R.diagnose(g, p, r, problem, policy, repairs, sample?.start);
      const log = describe(r, issue);
      state.rounds.push(log);
      yield { kind: 'diagnosis', log: clone(log) };
      if (issue.next) {
        revisions.push({ kind: issue.kind, before: p, after: issue.next });
        p = issue.next;
        state.variables = clone(p.research?.variables || []);
        repairs++;
        continue;
      }
      const locked = !policy.repair && (problem || !r || !R.assess(g, r).feasible);
      if (!r || locked || !issue.search || !p.research) {
        state.reason = issue.reason || issue.cause;
        if (locked) state.reason = '只诊断，保留原始装置和条件';
        state.last = r || null;
        return null;
      }
      const trial = function* (x, callback) {
        return (yield* test(g, x, ck, callback, counter)).result;
      };
      const input = clone(p),
        remaining = p.research.budget - used;
      const canExtend =
        policy.repair && repairs < policy.repairLimit && g.extendMax > p.values.steps;
      input.research.budget = canExtend && remaining >= 16 ? Math.floor(remaining / 2) : remaining;
      const study = context.memory.study(
        'local',
        [E.shape(input), ck ? Planner.snapshot(ck) : null, g.until, g.watch],
        input.research.variables,
        g.goals,
        state.index,
      );
      const task = S.optimize(input, render, {
        trial,
        until: g.until,
        required: g.watch,
        prior: study.propose,
      });
      let optimization;
      for (;;) {
        const x = task.next();
        if (x.done) {
          optimization = x.value;
          break;
        }
        const q = x.value;
        yield { kind: q.record ? 'row' : 'search', ...q };
      }
      used += optimization.rows.length;
      study.record?.(optimization.rows);
      state.search = {
        steps: p.values.steps,
        rows: optimization.rows,
        winner: optimization.winner,
        effects: optimization.effects,
        verified: optimization.verified,
        feasible: optimization.feasible,
      };
      state.last = optimization.alternative || r;
      if (optimization.next)
        context.current = { ...context.current, p: optimization.next, result: state.last };
      if (!optimization.feasible || !optimization.verified) {
        const best = state.last;
        const retry = R.replan(g, p, optimization, policy, repairs, p.research.budget - used);
        if (retry) {
          const record = describe(best, retry);
          state.rounds.push(record);
          (state.previousSearches ??= []).push(state.search);
          delete state.search;
          yield { kind: 'diagnosis', log: clone(record) };
          revisions.push({ kind: retry.kind, before: p, after: retry.next });
          p = retry.next;
          repairs++;
          continue;
        }
        const result = R.assess(g, best);
        const failures = result.checks.filter((c) => !c.pass);
        const issue = {
          kind: 'exhausted',
          cause: '在给定边界和预算内未获得同时满足要求的读数',
          evidence: failures.map(
            (c) =>
              best.readings[c.key].trace[0] +
              ' · ' +
              (c.value === null ? c.reason : c.value + ' ' + best.readings[c.key].unit),
          ),
          reason: '保留最接近的试算，不传入下一阶段',
        };
        if (optimization.next) issue.edits = R.changes(p, optimization.next);
        const rejected = describe(best, issue);
        state.rounds.push(rejected);
        state.reason = issue.cause;
        yield { kind: 'diagnosis', log: clone(rejected) };
        return null;
      }
      candidate = optimization.next || p;
      const win = optimization.alternative || optimization.base;
      const changes = R.changes(p, candidate);
      const selected = optimization.rows[optimization.winner - 1];
      const log2 = describe(win, {
        kind: 'optimized',
        cause: '由实际试算选择第 ' + optimization.winner + ' 组',
        evidence: [
          '共试算 ' +
            optimization.rows.length +
            ' 组，本次提议使用 ' +
            selected.training +
            ' 组完整读数',
        ],
        edits: changes,
      });
      state.rounds.push(log2);
      yield { kind: 'choice', log: clone(log2) };
      baseline = { result: win };
      break;
    }
    state.controls = [];
    for (const experiment of R.controls(candidate, revisions, g.p)) {
      const { p: contrast, key, title } = experiment;
      yield { kind: 'withdraw', title };
      let comparison;
      try {
        const replay = yield* test(g, contrast, ck, render, counter),
          obs = replay.result;
        const result = R.assess(g, obs);
        comparison = {
          title,
          key,
          valid: true,
          passed: result.feasible,
          values: summarize(obs),
          ...(obs.stability && { stability: obs.stability }),
          reason: result.checks
            .filter((c) => !c.pass)
            .map((c) => c.reason || obs.readings[c.key].trace[0] + ' 偏离目标')
            .join('、'),
        };
      } catch (e) {
        if (/计算预算/.test(e.message)) throw e;
        comparison = { title, key, valid: false, passed: false, values: {}, reason: e.message };
      }
      state.controls.push(comparison);
    }
    yield { kind: 'verify' };
    const check = yield* test(g, candidate, ck, render, counter);
    if (
      !equal(check.result.readings, baseline.result.readings) ||
      !equal(check.result.events, baseline.result.events) ||
      !R.assess(g, check.result).feasible
    )
      throw Error('从当前阶段起点复算未通过');
    accepted = check;
    state.verified = true;
    state.maxSteps = candidate.values.steps;
    state.status = 'passed';
    state.conditionChanges = R.changes(g.p, candidate);
    state.selected = check.result;
    state.checks = R.assess(g, check.result).checks;
    state.start = Planner.snapshot(check.start);
    state.terminal = Planner.snapshot(check.world);
    state.inventory = B.inventory(check.start);
    state.action = check.action;
    delete state.last;
    return { ...accepted, p: candidate, g };
  }
  function zeroPage(accepted) {
    const page = B.build(accepted[0].p);
    delete page.setup;
    page.name = '连续实验 · ' + accepted.length + ' 阶段';
    page.edits[0].action = '从空白搭建并按阶段干预';
    const w = page.edits[0].state;
    w.triggers = w.triggers.filter((t) => t.action !== 'pause');
    w.program = {
      version: 1,
      end: accepted.at(-1).world.frame,
      commands: accepted.slice(1).map((stage) => clone(stage.action)),
    };
    page.selected = accepted[0].observer.bench.a;
    return N.validate(page);
  }
  // Recompute one uninterrupted notebook from frame zero. All moving objects,
  // event IDs and measurement series must agree with the checkpoint trials.
  function* confirm(page, accepted, render) {
    const tape = new N.Tape(N.restore(JSON.parse(JSON.stringify({ version: N.version, page }))));
    const checks = [];
    for (const [i, a] of accepted.entries()) {
      const first = i ? T.apply(tape.now, a.action) : tape.now;
      const compare = B.instruments(a.observer, first);
      compare.step(first);
      for (let step = 1; step <= a.result.steps; step++) {
        tape.advance();
        const w = tape.now;
        validateState(w);
        compare.step(w);
        if (w.stop && w.frame !== page.edits[0].state.program.end) throw Error('连续复验提前停止');
        if (render) {
          tape.measured = compare.live();
          render(tape);
        }
        if (render || step % 6 === 0)
          yield { kind: 'replay', index: i + 1, frame: step, total: a.result.steps, tick: w.frame };
      }
      const r = compare.result();
      const physical = (w) => {
        const { program, stop, events, overflow, ...state } = w;
        return state;
      };
      const stable =
        !a.g.hold || equal(R.stability(a.g.goals, r.readings, r.steps, r.dt), a.result.stability);
      const pass =
        stable &&
        equal(r.readings, a.result.readings) &&
        equal(physical(tape.now), physical(a.world)) &&
        equal(r.events, a.result.events) &&
        r.audit.runtime === 'checked' &&
        equal(r.audit.analytic, a.result.audit.analytic);
      if (!pass) throw Error('第 ' + (i + 1) + ' 阶段与整页连续复算不一致');
      checks.push({ phase: i + 1, frame: tape.now.frame, passed: true });
    }
    return checks;
  }
  function* run(question, options = {}, render = null, library = null) {
    const draft = Planner.plan(question, options),
      accepted = [];
    const context = {
      memory: E.session(library, draft.policy.learn),
      remaining: draft.policy.branchBudget,
      current: null,
    };
    const report = {
      ...draft,
      stages: [],
      verified: false,
      complete: false,
      status: 'running',
      checks: [],
      backtracks: [],
      frames: 0,
    };
    const count = { frames: 0 };
    yield { kind: 'plan', draft: clone(draft) };
    for (const spec of draft.stages) {
      context.current = null;
      const ck = accepted.at(-1)?.world || null;
      const stage = {
        ...spec,
        from: ck?.frame || 0,
        status: 'running',
        verified: false,
        rounds: [],
      };
      report.stages.push(stage);
      yield { kind: 'stage', index: spec.index, spec: clone(spec) };
      try {
        const g = Planner.compile(spec, ck, {
          prior: accepted.at(-1)?.observer.bench,
          records: accepted,
        });
        const work = execute(g, stage, ck, draft.policy, render, count, context);
        let done;
        for (;;) {
          const x = work.next();
          if (x.done) {
            done = x.value;
            break;
          }
          yield { kind: 'integrate', ...x.value, index: spec.index };
        }
        if (done) accepted.push(done);
        else stage.status = 'blocked';
      } catch (e) {
        stage.status = 'blocked';
        stage.reason = e.message;
        stage.rounds.push({
          round: stage.rounds.length + 1,
          status: 'blocked',
          cause: e.message,
          edits: [],
          evidence: [],
          passed: false,
        });
      }
      if (
        !stage.verified &&
        accepted.length &&
        context.current?.result &&
        draft.policy.repair &&
        draft.policy.backtrack &&
        draft.policy.repairLimit > 0 &&
        context.remaining > 0 &&
        count.frames < 120000
      ) {
        const task = Backtrack.retry({
          draft,
          report,
          accepted,
          context,
          stage,
          test,
          render,
          count,
        });
        try {
          for (;;) {
            const part = task.next();
            if (part.done) break;
            yield { kind: 'branch', index: spec.index, ...part.value };
          }
        } catch (e) {
          stage.notes.push('前段回溯未采用，' + e.message);
          const track = report.backtracks.at(-1);
          if (track?.failed === spec.index && !track.verified) track.reason = e.message;
        }
      }
      yield { kind: 'finished', index: spec.index, stage: clone(stage) };
      if (!stage.verified) {
        for (const item of draft.stages.slice(spec.index))
          report.stages.push({
            ...item,
            status: 'skipped',
            verified: false,
            rounds: [],
            reason: '依赖的前序阶段未通过',
          });
        break;
      }
    }
    if (accepted.length) {
      const page = zeroPage(accepted);
      report.checks = yield* confirm(page, accepted, render);
      report.page = page;
    }
    report.frames = count.frames;
    report.resolved = accepted.length;
    report.complete = accepted.length === draft.stages.length;
    report.verified = report.complete && report.checks.length === accepted.length;
    report.status = report.verified ? 'passed' : 'blocked';
    report.learning = context.memory.finish();
    for (const proposal of report.learning.proposals) {
      const stage = report.stages[proposal.stage - 1];
      const readings = (stage.selected || stage.last || stage.original)?.readings || {};
      proposal.channels = Object.fromEntries(
        Object.entries(readings).map(([k, v]) => [k, { name: v.trace[0], unit: v.unit }]),
      );
    }
    return report;
  }
  return {
    plan: Planner.plan,
    examples: Planner.examples,
    recovery: Planner.recovery,
    run,
    experience: E,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveProtocol;
