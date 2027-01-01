'use strict';
// Compose a custom SI apparatus from dimensioned clauses without evaluating user-supplied code.
const LiveAssembly = (() => {
  const node = typeof module === 'object' && module.exports;
  const B = node ? require('./live-builder.js') : LiveBuilder;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const devices = {
    plane: /绝对平面|无限平面|水平地面|地板/,
    board: /有限板|斜板|挡板/,
    timer: /光电门|计时门/,
    meter: /仪表|速率表|速度表|高度表|测力表/,
    box: /长方体|方块|木块/,
    ball: /小球|球体|钢球|碰撞球|圆球/,
    wheel: /圆柱轮|车轮/,
    probe: /探针/,
  };
  const names = Object.keys(devices);
  const controls = {
    vx: /初?速度x|x(?:方向|向)?初?速(?:度)?|水平初速(?:度)?|vx/,
    vy: /初?速度y|y(?:方向|向)?初?速(?:度)?|vy/,
    vz: /初?速度z|z(?:方向|向)?初?速(?:度)?|竖直初速(?:度)?|vz/,
    x: /位置x|横坐标|x坐标|(?<![a-z])x/,
    y: /位置y|y坐标|(?<![a-z])y/,
    z: /位置z|z坐标|高度|离地|(?<![a-z])z/,
    rx: /绕x轴?|旋转x|rx/,
    ry: /绕y轴?|旋转y|坡角|倾角|ry/,
    a: /绕z轴?|旋转z|方位角/,
    massKg: /质量|重量|球重|重/,
    radius: /半径/,
    rad: /探测半径|半径/,
    rest: /恢复系数|回弹系数|弹性系数/,
    mu: /摩擦系数|摩擦因数|摩擦/,
    length: /长度|长/,
    width: /宽度|宽/,
    height: /块高|厚度/,
  };
  const scalar = '[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)';
  const u = '(cm/s|m/s|km/h|mm|cm|kg|g|m|度|%)?';
  const triple = new RegExp(
    '(位置|坐标|初始速度|初速度|速度|旋转)\\s*[:=为]?\\s*[(（]\\s*(' +
      scalar +
      ')\\s*[,，]\\s*(' +
      scalar +
      ')\\s*[,，]\\s*(' +
      scalar +
      ')\\s*[)）]\\s*' +
      u,
    'g',
  );
  const bounds = new RegExp(
    '(' + scalar + ')\\s*' + u + '\\s*(?:至|~|到|–|—|-)\\s*(' + scalar + ')\\s*' + u,
    'g',
  );
  const one = new RegExp('(' + scalar + ')\\s*' + u, 'g');
  const selectKey = (schema, t) => {
    let best;
    for (const [key, re] of Object.entries(controls)) {
      if (!Object.hasOwn(schema, key)) continue;
      const m = re.exec(t.toLowerCase().replace(/\s+/g, ''));
      if (m && (!best || m[0].length > best.length)) best = { key, length: m[0].length };
    }
    return best?.key;
  };
  const active = (t) =>
    /从空白|自由搭建|按清单|自建场景|空白实验|空白场景|自定义实验/.test(t) &&
    /坐标|位置|速度\s*[(（]|[xyz]\s*=|绕[xyz]|探测半径|倾角|器材\s*[0-9]/.test(t) &&
    /[;。\n]/.test(t) &&
    !/微观/.test(t);
  function compose(text, convert, fragmentOnly = false) {
    const plan = B.initial('blank'),
      notes = [],
      rest = [],
      variables = [],
      roles = [];
    for (let chunk of text
      .split(/[;。\n]/)
      .map((s) => s.trim())
      .filter(Boolean)) {
      const deviceIds = names.filter((key) => devices[key].test(chunk));
      if (!deviceIds.length || /^(?:目标|希望|要求|观察|测量|调节|优化|限定|第\d+步)/.test(chunk)) {
        rest.push(chunk);
        continue;
      }
      if (
        deviceIds.length > 1 ||
        /(?:[2-9]|两|二|三|四|五)(?:个|颗|块|道)(?=小球|球体|钢球|方块|平面|光电门)/.test(chunk)
      )
        throw Error('自建场景请用分号分开器材，每件器材写一段，坐标可写成 (x,y,z)');
      const kind = deviceIds[0],
        index = plan.parts.length;
      const name = D.labels[kind] + ' ' + (index + 1);
      const { values } = B.part(plan, kind),
        schema = B.partSchema(plan, kind);
      const match = chunk.match(devices[kind]);
      const prefix = chunk.slice(0, match.index);
      if (/地球|月球|真空|重力|空气|风速/.test(prefix)) rest.push(prefix);
      if (/\d/.test(prefix) && !/(?:\d+\s*(?:个|颗|块|台|道)|器材\s*\d+)\s*$/.test(prefix))
        notes.push(name + ' 的量请写在器材名称后面');
      let fragment = chunk.slice(match.index + match[0].length);
      const assigned = new Set();
      function put(key, v) {
        if (!Object.hasOwn(schema, key)) throw Error(name + ' 没有 ' + key + ' 参数');
        if (assigned.has(key) && values[key] !== v)
          throw Error(name + ' 的' + schema[key].name + ' 设置重复');
        values[key] = v;
        assigned.add(key);
      }
      if (kind === 'meter') {
        const referenced = fragment.match(/(?:测量|绑定|跟踪|对象|器材)\s*(\d+)/);
        const subject = referenced
          ? +referenced[1]
          : plan.parts.findIndex((p) => ['ball', 'wheel', 'box'].includes(p.kind)) + 1;
        if (!subject || subject > index)
          throw Error('请把仪表放在被测物体之后或注明绑定的对象编号');
        values.subject = subject;
        if (referenced) fragment = fragment.replace(referenced[0], '');
        if (/高度/.test(chunk)) values.channel = 'z';
        else if (/法向力|测力/.test(chunk)) values.channel = 'meanNormal';
        else if (/动能/.test(chunk)) values.channel = 'kinetic';
        else if (/速度\s*x/.test(chunk)) values.channel = 'vx';
        else if (/加速度/.test(chunk)) values.channel = 'actualAcceleration';
        values.x = -1.65;
        values.z = 1.3;
      }
      if (['plane', 'board'].includes(kind)) {
        if (/穿透|穿过|放行/.test(chunk)) values.solid = 'pass';
        if (/吸附|粘住/.test(chunk)) values.solid = 'stick';
        if (/无摩擦|光滑/.test(chunk)) values.mu = 0;
        if (kind === 'plane') {
          if (/隔离/.test(chunk)) values.separate = 'block';
          if (/透光|透射/.test(chunk)) values.light = 'transmit';
          if (/吸收光|光吸收/.test(chunk)) values.light = 'absorb';
        }
      }
      fragment = fragment.replace(triple, (all, label, x, y, z, unit) => {
        const keys = /速度/.test(label)
          ? ['vx', 'vy', 'vz']
          : label === '旋转'
            ? ['rx', 'ry', 'a']
            : ['x', 'y', 'z'];
        for (const [j, num] of [x, y, z].entries()) {
          const key = keys[j];
          if (!Object.hasOwn(schema, key)) throw Error(name + ' 不支持此类三维设置');
          put(key, convert(+num, unit, schema[key]));
        }
        return ',';
      });
      const pending = [];
      fragment = fragment.replace(bounds, (all, x, a, y, b, i, s) => {
        const before = s.slice(0, i).split(/[,、]/).at(-1);
        const key = selectKey(schema, before);
        if (!key) throw Error('请明确 ' + name + ' 上 ' + all + ' 对应的参数');
        const f = schema[key],
          min = convert(+x, a || b, f),
          max = convert(+y, b || a, f);
        pending.push({ key, min, max });
        return ',';
      });
      for (const token of fragment.split(/[,、]/)) {
        const matches = [...token.matchAll(one)];
        for (const [i, item] of matches.entries()) {
          const [, n, unit] = item;
          const context = token.slice(
            i ? matches[i - 1].index + matches[i - 1][0].length : 0,
            item.index,
          );
          const key = selectKey(schema, context);
          if (!key) {
            notes.push(name + ' 未识别 ' + item[0]);
            continue;
          }
          put(key, convert(+n, unit, schema[key]));
        }
      }
      for (const { key, min, max } of pending) {
        if (!assigned.has(key) && (values[key] < min || values[key] > max))
          values[key] = +(0.5 * (min + max)).toPrecision(10);
        variables.push({ key: 'part.' + index + '.' + key, min, max });
      }
      plan.parts.push({ kind, values });
      roles.push(name);
    }
    if (!plan.parts.length || (!fragmentOnly && !B.selected(plan)))
      throw Error('自建场景需要至少一个球、方块或车轮。请用分号分隔装置。');
    if (plan.parts.length > 24) throw Error('自建场景最多追加 24 件器材');
    return { parts: plan.parts, variables, notes, roles, text: rest.join(';') };
  }
  return { active, compose };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveAssembly;
