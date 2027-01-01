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
  const Study = node ? require('./live-study') : LiveStudy;
  const Balance = node ? require('./live-physics-audit') : LivePhysicsAudit;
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
        [context.current],
      );
      const task = S.optimize(input, render, {
        trial,
        until: g.until,
        required: g.watch,
        prior: study.propose,
        observe: study.observe,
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
  function* confirm(page, accepted, render, report) {
    const tape = new N.Tape(N.restore(JSON.parse(JSON.stringify({ version: N.version, page }))));
    const checks = [];
    for (const [i, a] of accepted.entries()) {
      const first = i ? T.apply(tape.now, a.action) : tape.now;
      const compare = B.instruments(a.observer, first);
      const balance = Balance.observer(report.design, first, i + 1);
      compare.step(first);
      for (let step = 1; step <= a.result.steps; step++) {
        tape.advance();
        const w = tape.now;
        validateState(w);
        compare.step(w);
        balance?.step(w);
        if (w.stop && w.frame !== page.edits[0].state.program.end) throw Error('连续复验提前停止');
        if (render) {
          tape.measured = compare.live();
          render(tape);
        }
        if (render || step % 6 === 0)
          yield { kind: 'replay', index: i + 1, frame: step, total: a.result.steps, tick: w.frame };
      }
      const r = compare.result();
      if (balance) {
        const item = balance.finish();
        (report.balances ??= []).push(item);
        if (!item.passed)
          throw Error('第 ' + item.stage + ' 段' + item.tag + '的独立物理收支核对未通过');
      }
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
  function* conduct(draft, render, library, remaining, spent = 0, capture = null) {
    const accepted = [];
    const context = {
      memory: E.session(
        library,
        draft.policy.learn,
        draft.policy.transfer,
        draft.policy.forceLearning,
      ),
      remaining,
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
    const count = { frames: spent };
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
      report.checks = yield* confirm(page, accepted, render, report);
      report.page = page;
    }
    report.frames = count.frames - spent;
    report.resolved = accepted.length;
    report.complete = accepted.length === draft.stages.length;
    report.verified = report.complete && report.checks.length === accepted.length;
    report.status = report.verified ? 'passed' : 'blocked';
    if (capture && report.verified) capture(accepted);
    report.learning = context.memory.finish();
    const io = node ? require('./live-protocol-io') : LiveProtocolIO;
    for (const t of report.learning.transfers.flatMap(io.channels)) {
      const stage = report.stages[t.stage - 1];
      const selected = stage?.verified && stage.selected?.readings[t.key];
      t.final = selected ? selected.value : null;
      t.finalTrace =
        t.actual &&
        selected &&
        t.correction?.accepted &&
        selected.samples.length === t.actual.length
          ? selected.samples.slice()
          : null;
    }
    for (const proposal of report.learning.proposals) {
      const stage = report.stages[proposal.stage - 1];
      const readings = (stage.selected || stage.last || stage.original)?.readings || {};
      proposal.channels = Object.fromEntries(
        Object.entries(readings).map(([k, v]) => [k, { name: v.trace[0], unit: v.unit }]),
      );
    }
    return report;
  }
  // A forward measurement has no desired answer. Use one independent
  // reference run and freeze the prediction before constructing the test run.
  function* fixed(draft, render, library) {
    const { origin, input, baseline, unit, driven, length, release, tolerance } =
        draft.design.probe,
      policy = draft.policy;
    const spring = length !== undefined,
      control = spring ? 'bench.pullK' : 'bench.pullF';
    const reference = clone(draft);
    reference.stages[1].text = baseline;
    reference.stages[1].title = '基线载荷';
    reference.stages[1].why = '用基线' + driven + '实算响应，尚未施加测试载荷。';
    reference.stages[2].title = '测量基线';
    const memo = E.session(library, policy.learn, policy.transfer, policy.forceLearning);
    let before, after;
    yield { kind: 'probe', draft: clone(reference), label: '基线', load: origin };
    const ref = yield* conduct(reference, render, null, 0, 0, (accepted) => {
      before = accepted;
    });
    if (!ref.verified) {
      ref.status = 'blocked';
      ref.learning = memo.finish();
      ref.probe = { origin, input, failed: '基线' };
      return ref;
    }
    function measurement(records, x, index) {
      if (
        records
          .slice(1)
          .some((s, i) =>
            release && i > 0
              ? !!s.start.pull
              : spring
                ? s.start.pull?.k !== x || s.start.pull?.length !== length
                : s.start.pull?.force !== x,
          )
      )
        throw Error('实际加载量与固定值不符，中止定载复核');
      const measured = summarize(records.at(-1).result);
      if (!finite(measured.distance)) throw Error('未取得核间距读数');
      return {
        params: [x],
        index,
        measured,
        complete: true,
        feasible: true,
        phase: index === 1 ? 'base' : 'fixed',
      };
    }
    const axis = {
      stage: 1,
      control,
      key: '2.' + control,
      min: 0,
      max: spring ? 80 : 160,
      value: origin,
    };
    const signal = { op: 'observe', key: 'distance', tolerance };
    const study = memo.study(
      'fixed',
      [
        ref.stages[0].terminal,
        before.map((s) => s.result.steps),
        before[1].start.chem.settings,
        ...(spring || release ? [length ?? null, release] : []),
      ],
      [axis],
      [signal],
      3,
      before,
      input,
    );
    const row0 = measurement(before, origin, 1);
    study.observe?.(row0, before.at(-1).result, {}, before);
    const hint = study.propose?.([origin / axis.max], row0.measured);
    yield { kind: 'probe', draft: clone(draft), label: '定载', load: input };
    if (hint)
      yield {
        kind: 'transfer',
        event: 'forecast',
        index: 3,
        attempt: 2,
        insight: clone(hint.insight),
      };
    const job = conduct(draft, render, null, 0, ref.frames, (accepted) => {
      after = accepted;
    });
    let result;
    for (;;) {
      const e = job.next();
      if (e.done) {
        result = e.value;
        break;
      }
      yield e.value.kind === 'integrate' ? { ...e.value, attempt: 2 } : e.value;
    }
    result.frames += ref.frames;
    result.probe = {
      origin,
      input,
      unit,
      driven,
      length,
      release,
      tolerance,
      frames: ref.frames,
      checks: ref.checks,
      balances: ref.balances,
      baseline: ref.stages.at(-1).selected.readings.distance,
    };
    if (result.verified) {
      if (!equal(ref.stages[0].terminal, result.stages[0].terminal))
        throw Error('定载试验与基线的成键状态不同');
      const sample = measurement(after, input, 2);
      if (hint) sample.phase = 'transfer';
      const check = study.observe?.(sample, after.at(-1).result, hint || {}, after);
      if (check) yield { kind: 'transfer', event: 'compare', index: 3, attempt: 2, insight: check };
      study.record?.([row0, sample]);
    }
    result.learning = memo.finish();
    for (const v of result.learning.transfers) {
      v.final = v.observed;
      v.finalTrace = null;
    }
    return result;
  }
  // Keep both designs isolated. Failed experiments may supply *measured*
  // rows when the whole job finishes, never world states for a new branch.
  function* run(question, options = {}, render = null, library = null) {
    const draft = Planner.plan(question, options);
    if (draft.design?.probe) return yield* fixed(draft, render, library);
    const { design, policy } = draft;
    const total = policy.branchBudget;
    const flight = design?.flight;
    const swap =
      (design?.alternative || (flight && (flight.canOrder || flight.canWiden))) &&
      policy.hardware &&
      policy.repair &&
      policy.backtrack &&
      policy.repairLimit > 0 &&
      total >= 6;
    if (!swap) return yield* conduct(draft, render, library, total);
    const firstBook = library ? clone(library) : null;
    const first = yield* conduct(
      draft,
      render,
      firstBook,
      flight ? total : Math.max(3, Math.floor(total * 0.45)),
    );
    const used = first.backtracks.reduce((n, t) => n + t.rows.length, 0);
    const schedule = first.backtracks.at(-1)?.schedule;
    if (
      first.verified ||
      (flight && (!schedule?.changed || used >= total)) ||
      first.resolved < 1 ||
      !first.backtracks.length ||
      first.frames >= 119000 ||
      first.backtracks.some((t) => t.conflict)
    ) {
      if (library && policy.learn) library.groups = firstBook.groups;
      return first;
    }
    const alternative = design.alternative;
    const next = flight ? Planner.reorder(draft, schedule.best) : clone(draft);
    if (!flight) {
      next.design = { ...design, ...alternative };
      delete next.design.alternative;
      next.stages = next.stages.map((stage, i) =>
        i ? { ...stage, ...alternative.steps[i] } : stage,
      );
    }
    const old = first.backtracks.at(-1);
    if (flight)
      for (const item of first.learning.transfers) {
        for (let v = item; v; v = v.other) {
          if (v.correction && !v.correction.retried)
            v.correction.text = '当前时序受限，改从第一段重排驱动并复算。';
        }
      }
    const replan = {
      previous: design.tool,
      replacement: next.design.tool,
      from: flight ? 1 : 2,
      ...(flight && { schedule }),
      failed: old.failed,
      goal: design.goal,
      spent: used,
      remaining: total - used,
      frames: first.frames,
      prior: old,
      reason: old.reason,
      evidence: old.evidence,
      previousPlan: first.stages.map((s) => ({ title: s.title, text: s.text, status: s.status })),
      transfers: first.learning.transfers,
    };
    yield { kind: 'redesign', replan: clone(replan), draft: clone(next) };
    const secondBook = library ? clone(library) : null;
    const result = yield* conduct(next, render, secondBook, total - used, first.frames);
    if (
      (flight
        ? !equal(result.stages[0].start, first.stages[0].start)
        : !equal(result.stages[0].terminal, first.stages[0].terminal)) ||
      (result.stages.at(-1).goals && !equal(result.stages.at(-1).goals, first.stages.at(-1).goals))
    )
      throw Error('重新设计时初态或目标改变，未采用新装置');
    result.replan = { ...replan, verified: result.verified };
    result.frames += first.frames;
    if (library && policy.learn) {
      const combined = E.merge(firstBook, secondBook);
      library.groups = combined.groups;
      result.learning.after = E.count(combined);
      result.learning.added += first.learning.added;
    }
    return result;
  }
  // Isolated transfer comparison: train on exactly one user-specified source,
  // freeze it, then solve a different target with and without that library.
  function* paired(source, question, options = {}, render = null, library = null, grid) {
    const training = Planner.plan(source, options);
    const target = Planner.plan(question, options);
    if (!training.policy.learn || !target.policy.learn || !target.policy.transfer)
      throw Error('对照实验需要启用历史学习和跨实验迁移');
    if (training.question.trim() === target.question.trim())
      throw Error('请让来源实验和目标题使用不同条件');
    const registration = grid === undefined ? null : Study.matrix(training, target, grid, options);
    const book = E.empty();
    yield { kind: 'arm', name: 'source', draft: clone(training) };
    const prior = yield* run(source, options, render, book);
    const frozen = E.encode(book);
    yield { kind: 'arm', name: 'cold', draft: clone(target) };
    const cold = yield* run(question, { ...options, learn: false }, render, null);
    // Measure any additional grid points first so that the last live scene
    // and all ordinary exports continue to represent the requested primary.
    // Each run reads the exact same frozen source, never its neighbours.
    const tasks = registration?.tasks || [target],
      rows = [];
    let warm,
      collection = E.read(frozen);
    for (const [j, task] of tasks.entries()) {
      const isolated = E.read(frozen);
      const batch = registration
        ? {
            number: j + 1,
            total: tasks.length,
            material: task.design.conditions[0],
            load: task.design.probe.input,
            unit: task.design.probe.unit,
          }
        : null;
      yield { kind: 'arm', name: 'warm', draft: clone(task), ...(batch && { batch }) };
      warm = yield* run(task.question, options, render, isolated);
      if (registration) {
        const row = Study.summarize(warm);
        rows.push(row);
        yield { kind: 'score', batch, matched: row.matched, error: row.signal?.error ?? null };
      }
      if (library) collection = registration ? E.merge(collection, isolated) : isolated;
    }
    if (registration) warm.sweep = Study.score(rows, registration.config);
    const io = node ? require('./live-protocol-io') : LiveProtocolIO;
    warm.comparison = io.comparison(cold, warm);
    const compact = (r) => ({
      question: r.question,
      verified: r.verified,
      frames: r.frames,
      resolved: r.resolved,
      attempts: io.attempts(r),
      checks: r.checks,
      steps: r.stages.map((s) => ({
        stage: s.index,
        title: s.title,
        text: s.text,
        status: s.status,
        readings: io.rows(s),
        reason: s.reason || '',
      })),
    });
    warm.training = {
      source: compact(prior),
      samples: E.count(book),
      cold: compact(cold),
      groups: book.groups.map((g) => ({ id: g.id, count: g.data.length })),
      isolated: true,
    };
    if (library) library.groups = E.merge(library, collection).groups;
    return warm;
  }
  return {
    plan: Planner.plan,
    suggest: Study.suggest,
    matrix: Study.matrix,
    examples: Planner.examples,
    recovery: Planner.recovery,
    pairs: Planner.pairs,
    run,
    paired,
    experience: E,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveProtocol;
