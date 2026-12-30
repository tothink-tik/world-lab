'use strict';
// Tiny offline retrieval classifier. The examples contain no answers, fitted parameters or test rows.
// IDF and class neighbours are learnt from this labelled corpus on first use.
const LiveIntent = (() => {
  const corpus = {
    hurdle: [
      '把球从障碍物上方扔过去',
      '让球越过栏杆落进目标区',
      '投球避开墙壁不撞上挡板',
      '保证过墙的净空高度',
      '跨越栅栏后落地',
      '球越过一道障碍飞向远处',
      '飞过横杆后落多远',
      'clear obstacle fence projectile',
    ],
    launch: [
      '把球扔到指定位置',
      '从高处向斜上方抛出',
      '让石头飞得更远',
      '不同角度的投球落点和滞空时间',
      '发射方向和速度对水平射程的影响',
      '仰角多大能飞到最远处',
      '球要以多快的速度抛出',
      '抛体在空中多久达到最高点',
      'projectile angle range flight time',
    ],
    drop: [
      '一个小球从空中掉下去',
      '比较真空中的落地时间',
      '球落地之后能弹多高',
      '松开手后自由下坠',
      '月球表面落球能否弹回来',
      '竖直扔下球再回弹',
      '触地速度和恢复系数',
      'dropped ball bounce rebound',
    ],
    duel: [
      '两个球正面碰撞',
      '两颗球迎头撞在一起',
      '相向而行碰后第二个球多快',
      '碰撞后速度和动量传递',
      '小球追上另一个球并撞击',
      '首撞时间与反弹系数',
      'a球和b球分别向右向左运动',
      'colliding balls impact velocity',
    ],
    spring: [
      '用弹性连接拉住两个小球',
      '拉伸后松开振动周期',
      '振子经过一段时间伸长多少',
      '双球之间用弹簧连接',
      '调整劲度和阻尼使振幅减小',
      '震荡周期与弹簧原长',
      'spring oscillator damping',
    ],
    cart: [
      '沿斜坡下滑的小车',
      '小车带着载荷在坡道上走',
      '改变坡角使车子滑行',
      '斜坡上的小车受什么力',
      '倾角和推力如何影响载荷',
    ],
    drive: [
      '如何让汽车轮子不打滑',
      '电机转速调到多大',
      '四个轮子驱动的车能跑多快',
      '马达带动四轮车跑得远',
      '改变扭矩与轮胎摩擦',
    ],
    incline: ['球弹到斜面上', '倾斜的平面反弹方向', '斜板上的碰撞', '撞上斜坡水平位移'],
    cascade: ['球滚下斜面推方块再带动弹簧车', '弹簧小车和光电门联动', '斜坡碰撞连锁装置'],
    piston: [
      '密闭气缸的活塞能升高多少',
      '用气体推动负载',
      '氢气做功带动活塞',
      '气压变化和活塞行程',
    ],
    atom: [
      '电子绕着质子运动',
      '质子电子成为氢原子',
      '氢核和电子的轨道是否稳定',
      '观察环绕半径和轨道倾角',
      '稳定的氢原子',
    ],
    pair: ['两颗氢原子相互接近', '氢原子相撞能否束缚', '双氢原子核间距变化', '让两颗氢迎面运动'],
    dihydrogen: [
      '四个基本粒子构建氢分子',
      '两个质子两个电子合成氢气',
      '氢分子键长',
      '两对电子质子',
    ],
    water: [
      '从粒子拼出水分子',
      '让两个氢和一个氧结合',
      '两个质子电子对与氧原子结合成水',
      '水的键角和氧氢键长',
      'h2o分子的夹角',
      '水分子的稳定结构',
    ],
    nitrogen: [
      '氮气受到外电场',
      '让氮分子处于不同场强中',
      'n2的核间距离和电子响应',
      '双氮分子的极化率',
      '氮气诱导偶极矩',
      '轴向与横向极化率',
    ],
    methylene: [
      '亚甲基永久偶极',
      '改变ch2的初始键角',
      '单重态在电场中的响应',
      '两条碳氢键与偶极矩',
    ],
    exchange: ['氮原子碰撞羟基发生换键', '三体反应过程中旧键何时断裂', '入射偏移改变氮氢距离'],
    mass: [
      '两个质量不同的球受到相同推力',
      '同样大小的水平力产生多大速度差',
      '同力作用下重球和轻球',
    ],
    chain: ['几个球排成直线连续传撞', '碰撞沿着球列传递', '牛顿摆'],
    timing: ['用两个光电门测速度', '通过双门的时间间隔', '用两道光电门测速'],
    spin: ['偏心冲击使方块转动', '偏心碰撞和自转', '撞击物体边缘的角速度'],
  };
  function features(text) {
    const t = text
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\d.]+/g, ' ')
      .replace(/[^\p{L}\p{Script=Han}]+/gu, ' ');
    const words = new Set();
    for (const chunk of t.split(' ')) {
      for (let i = 0; i < chunk.length; i++)
        for (const j of [1, 2, 3]) if (i + j <= chunk.length) words.add(chunk.slice(i, i + j));
    }
    return words;
  }
  function train(samples) {
    const rows = Object.entries(samples).flatMap(([key, list]) =>
      list.map((text) => ({ key, terms: features(text) })),
    );
    const count = new Map();
    for (const { terms } of rows)
      for (const word of terms) count.set(word, (count.get(word) || 0) + 1);
    const weights = new Map(
      Array.from(count, ([word, n]) => [
        word,
        (1 + Math.log((rows.length + 1) / (1 + n))) ** 2 *
          (word.length === 1 ? 0.37 : word.length === 2 ? 1 : 1.35),
      ]),
    );
    const length = (terms) =>
      Math.sqrt(Array.from(terms).reduce((s, w) => s + (weights.get(w) || 0), 0));
    for (const row of rows) row.norm = length(row.terms);
    function rank(text) {
      const bag = features(text),
        l = length(bag);
      const scores = {};
      for (const row of rows) {
        let match = 0;
        for (const w of row.terms) if (bag.has(w)) match += weights.get(w);
        if (!match || !l || !row.norm) continue;
        (scores[row.key] ??= []).push(match / (l * row.norm));
      }
      return Object.entries(scores)
        .map(([key, a]) => {
          a.sort((x, y) => y - x);
          return {
            key,
            score: +(a[0] * 0.75 + (a[1] || 0) * 0.18 + (a[2] || 0) * 0.07).toFixed(5),
          };
        })
        .sort((a, b) => b.score - a.score);
    }
    return { rank, size: rows.length };
  }
  let index;
  function route(text) {
    index ??= train(corpus);
    const top = index.rank(text).slice(0, 3);
    return {
      top,
      size: index.size,
      confident:
        !!top.length && top[0].score >= 0.225 && top[0].score - (top[1]?.score || 0) >= 0.04,
    };
  }
  return { route, train, corpus };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveIntent;
