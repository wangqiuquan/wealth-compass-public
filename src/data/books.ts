import type { BookStage } from '../types';

export interface BookItem {
  id: string;
  title: string;
  author: string;
  stage: BookStage;
  difficulty: number;
  audience: string;
  highlights: [string, string, string];
  action_tip: string;
  tags: string[];
}

export interface ChannelItem {
  name: string;
  platform: 'YouTube' | '播客' | '博客';
  lang: '中文' | '英文';
  url: string;
  style: string;
  why: string;
}

export const BOOK_STAGES: { id: BookStage; label: string; desc: string }[] = [
  { id: 'mindset', label: '第一阶 · 财商启蒙', desc: '零基础先建立正确金钱观与心态' },
  { id: 'index', label: '第二阶 · 指数配置', desc: '最适合上班族的低门槛稳健打法' },
  { id: 'value', label: '第三阶 · 价值与财报', desc: '看懂好公司、护城河与财务体检' },
  { id: 'cycle', label: '第四阶 · 周期与心理', desc: '理解人性弱点、风险与市场轮回' },
];

export const BOOKS: BookItem[] = [
  // Stage 1: Mindset (6)
  {
    id: 'b_psych_money',
    title: '金钱心理学',
    author: '摩根·豪泽尔',
    stage: 'mindset',
    difficulty: 1,
    audience: '所有新手必读第一本',
    highlights: [
      '理财成功更多靠行为克制，而不是多高的智商或复杂公式。',
      '财富的本质是你没有花掉的那部分钱，它买来的是选择权和自由。',
      '永远给计划留出容错空间，避免一次极端风险把你踢出牌桌。',
    ],
    action_tip: '先学会储蓄和保持耐心，而不是到处寻找暴富秘籍。',
    tags: ['心态', '入门', '经典'],
  },
  {
    id: 'b_bodo_dog',
    title: '小狗钱钱',
    author: '博多·舍费尔',
    stage: 'mindset',
    difficulty: 1,
    audience: '零基础、想培养存钱习惯的人',
    highlights: [
      '用童话故事讲透记账、储蓄、区分「想要」和「需要」的底层习惯。',
      '先存钱再消费，把收入的一部分放进不会轻易动用的「鹅」里生金蛋。',
      '明确写下自己的财务目标，比空喊想发财管用十倍。',
    ],
    action_tip: '发工资当天自动转 20% 进独立储蓄/理财账户。',
    tags: ['入门', '习惯', '存钱'],
  },
  {
    id: 'b_naval',
    title: '纳瓦尔宝典',
    author: '埃里克·乔根森 整理',
    stage: 'mindset',
    difficulty: 2,
    audience: '想突破打工收入天花板的年轻人',
    highlights: [
      '靠出卖时间很难真正致富，你需要拥有股权或能复制的资产。',
      '代码和媒体是无需许可的杠杆，睡着时也能替你产生价值。',
      '用长期复利 mindset 选择伴侣、朋友、职业和投资标的。',
    ],
    action_tip: '一边提升稀缺专业能力，一边持续把结余换成优质资产份额。',
    tags: ['财富', '杠杆', '认知'],
  },
  {
    id: 'b_rich_dad',
    title: '富爸爸穷爸爸',
    author: '罗伯特·清崎',
    stage: 'mindset',
    difficulty: 1,
    audience: '完全没接触过资产负债概念的人',
    highlights: [
      '资产是往你口袋里放钱的东西，负债是往你口袋外掏钱的东西。',
      '分清「高收入」和「高净资产」，避免收入涨了消费也跟着爆炸。',
      '提高财商本质上是学会读懂现金流方向。',
    ],
    action_tip: '盘点你名下每件大额物品：它是在持续产生现金，还是在耗钱？',
    tags: ['启蒙', '资产', '现金流'],
  },
  {
    id: 'b_road_freedom',
    title: '财务自由之路',
    author: '博多·舍费尔',
    stage: 'mindset',
    difficulty: 2,
    audience: '想做 7 年系统财务规划的上班族',
    highlights: [
      '把财务目标拆成「保障→安全→自由」三级台阶，一步步升级。',
      '详细拆解了如何摆脱消费负债并建立自动储蓄管道。',
      '教你区分投资与投机，靠时间和复利而非运气。',
    ],
    action_tip: '先算出自己 6 个月的基础生活费作为「财务保护垫」。',
    tags: ['规划', '储蓄', '脱贫'],
  },
  {
    id: 'b_millionaire_next',
    title: '邻家的百万富翁',
    author: '托马斯·斯坦利',
    stage: 'mindset',
    difficulty: 1,
    audience: '总觉得有钱人都在开豪车炫富的人',
    highlights: [
      '真正积累起大财富的人往往生活方式克制、量入为出。',
      '高消费的「伪富豪」只是高流水，净资产往往远低于低调储蓄者。',
      '坚持记账、控制大件消费并长期持有生产性资产是共性。',
    ],
    action_tip: '不和别人攀比消费面子，只比每年净资产增长了多少。',
    tags: ['实证', '节俭', '净资产'],
  },

  // Stage 2: Index & Allocation (6)
  {
    id: 'b_bogle',
    title: '约翰·博格常识投资',
    author: '约翰·博格',
    stage: 'index',
    difficulty: 2,
    audience: '所有不想盯盘炒股的普通人',
    highlights: [
      '扣除高昂手续费后，绝大多数主动基金长期跑不赢低费率宽基指数。',
      '与其大海捞针找赢家，不如直接买下整个草堆（全市场指数）。',
      '把费率压低 1%，复利 30 年能为你多留出非常惊人的财富。',
    ],
    action_tip: '把你的核心底仓交给低费率的宽基 ETF（如沪深300/标普500）。',
    tags: ['指数', 'ETF', '必读'],
  },
  {
    id: 'b_random_walk',
    title: '漫步华尔街',
    author: '伯顿·马尔基尔',
    stage: 'index',
    difficulty: 2,
    audience: '想系统了解股市、债券与泡沫史的人',
    highlights: [
      '回顾了郁金香狂热到互联网泡沫，说明人性贪婪从未改变。',
      '系统比较了技术分析、基本面分析与指数投资的真实胜率。',
      '为不同年龄段的普通人给出了清晰的股债配置比例参考。',
    ],
    action_tip: '不要迷信预测明天涨跌的大师，用长期资产配置应对不确定。',
    tags: ['经典', '配置', '指数'],
  },
  {
    id: 'b_luoshen_index',
    title: '指数基金投资指南',
    author: '银行螺丝钉',
    stage: 'index',
    difficulty: 1,
    audience: 'A 股与港股定投入门读者',
    highlights: [
      '用最接地气的中文把 A 股宽基、红利、行业指数一次性讲清楚。',
      '教你如何用 PE/PB 历史估值判断指数便宜还是贵，避免高位接盘。',
      '给出了「低估买、高估卖、拿住分红」的完整实操纪律。',
    ],
    action_tip: '结合本站「全球股市与估值」的便宜信号按月纪律定投。',
    tags: ['A股', '定投', '实操'],
  },
  {
    id: 'b_pring',
    title: '积极型资产配置指南',
    author: '马丁·普林格',
    stage: 'index',
    difficulty: 3,
    audience: '想理解经济周期与股债金轮动的人',
    highlights: [
      '把经济周期拆成六个清晰阶段，揭示债券、股票、商品谁先启动。',
      '用跨资产温度与趋势避免在股票大熊市里硬扛深跌。',
      '核心理念是「不同季节穿不同衣服」，平滑组合波动。',
    ],
    action_tip: '同时关注股市温度和 10 年期国债利率，做好股债搭配。',
    tags: ['周期', '配置', '宏观'],
  },
  {
    id: 'b_art_alloc',
    title: '资产配置的艺术',
    author: '戴维·达斯特',
    stage: 'index',
    difficulty: 3,
    audience: '有了一定本金想学机构级分散的人',
    highlights: [
      '决定长期收益 90% 以上的关键不是选股择时，而是大类资产配置。',
      '通过相关性低的资产（A股/美股/国债/黄金）降低整体回撤。',
      '强调定期再平衡：涨多了自动卖一点，跌多了自动补一点。',
    ],
    action_tip: '每年固定检查 1–2 次你的股/债/现金比例并做再平衡。',
    tags: ['分散', '再平衡', '进阶'],
  },
  {
    id: 'b_just_keep',
    title: '持续买进',
    author: '尼克·马吉乌利',
    stage: 'index',
    difficulty: 2,
    audience: '总是纠结「今天跌了明天买还是等大跌」的人',
    highlights: [
      '用海量美股历史数据证明：等「史诗级大底」往往跑输持续定投。',
      '只要手头有闲钱且计划长期持有，持续买入优质资产胜率更高。',
      '大幅降低投资焦虑，让你把精力放回提升主业收入上。',
    ],
    action_tip: '少猜明天最低点，设定固定发薪日自动定投计划。',
    tags: ['数据', '定投', '心态'],
  },

  // Stage 3: Value & Financials (6)
  {
    id: 'b_intelligent_inv',
    title: '聪明的投资者',
    author: '本杰明·格雷厄姆',
    stage: 'value',
    difficulty: 3,
    audience: '想理解价值投资根基的投资者',
    highlights: [
      '提出投资史最重要的三个概念：市场先生、内在价值、安全边际。',
      '明确区分了「防御型投资者」和「进取型投资者」的边界。',
      '第 8 章和第 20 章被巴菲特称作一生读过最好的投资章节。',
    ],
    action_tip: '永远不要为再好的故事支付毫无安全边际的高价。',
    tags: ['圣经', '安全边际', '价值'],
  },
  {
    id: 'b_most_important',
    title: '投资最重要的事',
    author: '霍华德·马克斯',
    stage: 'value',
    difficulty: 3,
    audience: '想学会逆向思考与控制风险的人',
    highlights: [
      '学会「第二层次思维」：不仅看公司好不好，还要看市场预期多高。',
      '买得好比买什么更重要——好公司买贵了照样亏钱。',
      '控制风险不是不波动，而是在判断错时别伤筋动骨。',
    ],
    action_tip: '市场人声鼎沸时多问一句「坏消息已经定价了吗？」',
    tags: ['风险', '逆向', '大师'],
  },
  {
    id: 'b_poor_charlie',
    title: '穷查理宝典',
    author: '查理·芒格',
    stage: 'value',
    difficulty: 3,
    audience: '追求多元思维与长期智慧的读者',
    highlights: [
      '反过来想，总是反过来想——先避开一定会导致失败的蠢事。',
      '用物理学、心理学、经济学等多学科模型看懂商业竞争。',
      '与其捡便宜的烟蒂公司，不如用合理价格买伟大的企业长期拿。',
    ],
    action_tip: '建立自己的「投资检查清单」，买入前逐条排查致命风险。',
    tags: ['智慧', '护城河', '经典'],
  },
  {
    id: 'b_buffett_letters',
    title: '巴菲特致股东的信',
    author: '沃伦·巴菲特',
    stage: 'value',
    difficulty: 3,
    audience: '想直接学习全球最伟大投资家实操思维的人',
    highlights: [
      '买股票就是买公司股权，关注护城河、自由现金流与管理层诚信。',
      '长期持有高 ROE 且不需要反复巨额砸钱再投资的优质生意。',
      '诚实剖析自己的每一次失误，教你用商业眼光看财报。',
    ],
    action_tip: '只买自己能用三句话讲清楚「怎么赚钱、别人为什么抢不走」的公司。',
    tags: ['巴菲特', '股权', '商业'],
  },
  {
    id: 'b_read_fin',
    title: '手把手教你读财报',
    author: '唐朝',
    stage: 'value',
    difficulty: 2,
    audience: '看财报头疼、想排查财务造假的 A 股新手',
    highlights: [
      '用极其通俗的语言拆解资产负债表、利润表与现金流量表。',
      '重点教你识别虚增利润、大存大贷、商誉爆雷等常见排雷信号。',
      '看完后能自己判断一家公司是「真赚钱」还是「纸面富贵」。',
    ],
    action_tip: '看个股先盯三条：营收利润是不是一起涨、ROE 高不高、负债稳不稳。',
    tags: ['财报', '排雷', 'A股'],
  },
  {
    id: 'b_peter_lynch',
    title: '彼得·林奇的成功投资',
    author: '彼得·林奇',
    stage: 'value',
    difficulty: 2,
    audience: '想从日常生活中发现优质企业的散户',
    highlights: [
      '普通人最大的优势是贴近生活，常能比机构更早感知爆款品牌。',
      '把股票分成缓慢增长、稳健、快速、周期、困境反转、隐蔽资产六类。',
      '不同类型公司要用完全不同的买卖标准，切忌一刀切。',
    ],
    action_tip: '多留意你和家人每天真正愿意反复掏钱复购的好产品。',
    tags: ['选股', '消费', '实用'],
  },

  // Stage 4: Cycle & Behavior (6)
  {
    id: 'b_cycle',
    title: '周期',
    author: '霍华德·马克斯',
    stage: 'cycle',
    difficulty: 3,
    audience: '总在牛市追高、熊市割肉的人',
    highlights: [
      '经济、信贷、盈利与市场情绪都像钟摆一样在极端之间来回摆动。',
      '虽然没人能精准预测转折日，但我们完全能判断「现在大概在钟摆哪一端」。',
      '温度计的本质就是把抽象的市场周期变成可视的坐标。',
    ],
    action_tip: '多问自己「现在属于偏冷还是过热」，而不是问「下周会不会涨」。',
    tags: ['周期', '情绪', '温度'],
  },
  {
    id: 'b_antifragile',
    title: '反脆弱',
    author: '纳西姆·塔勒布',
    stage: 'cycle',
    difficulty: 4,
    audience: '希望构建抗黑天鹅资产组合的进阶读者',
    highlights: [
      '提出「杠铃策略」：大头放极度安全资产，小头放高弹性不对称机会。',
      '避免中间态的伪稳健高风险产品（赚一点小钱却承担爆雷大风险）。',
      '在不确定世界中，活下来永远比短期赚得多更重要。',
    ],
    action_tip: '底仓用国债/红利/宽基守住下限，只用小仓位参与高波动科技。',
    tags: ['风险', '杠铃', '思维'],
  },
  {
    id: 'b_thinking_fast',
    title: '思考，快与慢',
    author: '丹尼尔·卡尼曼',
    stage: 'cycle',
    difficulty: 4,
    audience: '想克服情绪化追涨杀跌的人',
    highlights: [
      '人类亏 100 块的痛苦大约是赚 100 块快乐的两倍（损失厌恶）。',
      '直觉快思考在投资中极易掉进羊群效应、锚定效应和过度自信陷阱。',
      '提前写下交易规则，用慢思考对抗盘中的恐惧与贪婪。',
    ],
    action_tip: '买入前先写下「什么情况下我会卖出」，盘中不临时拍脑袋。',
    tags: ['心理学', '行为金融', '诺奖'],
  },
  {
    id: 'b_irrational',
    title: '非理性繁荣',
    author: '罗伯特·席勒',
    stage: 'cycle',
    difficulty: 4,
    audience: '想看懂股市和楼市泡沫形成机理的人',
    highlights: [
      '诺奖得主剖析「新经济叙事」如何一步步推高资产泡沫。',
      '提出著名的周期调整市盈率（CAPE），帮助理性衡量长期估值。',
      '当街边所有人都在谈论某个稳赚资产时，往往是最危险的时刻。',
    ],
    action_tip: '对「这次不一样」的暴富故事永远保持三分警惕。',
    tags: ['泡沫', '历史', '估值'],
  },
  {
    id: 'b_black_swan',
    title: '黑天鹅',
    author: '纳西姆·塔勒布',
    stage: 'cycle',
    difficulty: 4,
    audience: '想深刻理解极端风险与杠杆危害的人',
    highlights: [
      '金融市场里真正改变命运的，往往是极其罕见却杀伤力巨大的极端事件。',
      '永远不要因为过去 5 年没暴跌，就加满杠杆赌明年也一定安全。',
      '把现金储备当成应对黑天鹅的免费期权。',
    ],
    action_tip: '坚决不借钱炒股，永远保留不被强制平仓的底气。',
    tags: ['黑天鹅', '风控', '去杠杆'],
  },
  {
    id: 'b_fooled_random',
    title: '随机漫步的傻瓜',
    author: '纳西姆·塔勒布',
    stage: 'cycle',
    difficulty: 3,
    audience: '经常羡慕股神短期翻倍故事的人',
    highlights: [
      '我们极易把短期「运气好」误认为「实力强」。',
      '幸存者偏差让媒体只报道暴富赢家，却沉默了无数亏损出局者。',
      '用可复现的长期系统代替一次性的赌大小。',
    ],
    action_tip: '看到任何「稳赚高收益战绩图」，先问它有没有经历过完整熊市。',
    tags: ['运气', '概率', '防骗'],
  },
];

export const CURATED_CHANNELS: ChannelItem[] = [
  { name: '小Lin说', platform: 'YouTube', lang: '中文', url: 'https://www.youtube.com/channel/UCv-GQVqVCRipu1gUiN8yKIQ', style: '轻松科普', why: '全球宏观、利率、国家经济史讲得最好懂' },
  { name: '硅谷101', platform: 'YouTube', lang: '中文', url: 'https://www.youtube.com/channel/UCd5AYYgeVHSO8eafpnkix6A', style: '深度访谈', why: '看懂 AI、芯片与前沿科技商业格局' },
  { name: 'MoneyXYZ', platform: 'YouTube', lang: '中文', url: 'https://www.youtube.com/channel/UCh4QrR5V6reIojGpRqkTbYw', style: '通俗理财', why: '指数定投与美股优质公司拆解' },
  { name: 'NaNa说美股', platform: 'YouTube', lang: '中文', url: 'https://www.youtube.com/channel/UCFhJ8ZFg9W4kLwFTBBNIjOw', style: '美股复盘', why: '快速跟进美股盘面与科技龙头财报' },
  { name: 'Ben Felix', platform: 'YouTube', lang: '英文', url: 'https://www.youtube.com/channel/UCDXTQ8nWmx_EhZ2v-kp7QxA', style: '学术实证', why: '基于论文讲透指数投资与财务决策，零废话' },
  { name: 'The Plain Bagel', platform: 'YouTube', lang: '英文', url: 'https://www.youtube.com/channel/UCFCEuCsyWP0YkP3CZ3Mr01Q', style: '新手防坑', why: 'CFA 主理，专门揭穿网红理财谬误与骗局' },
  { name: 'Patrick Boyle', platform: 'YouTube', lang: '英文', url: 'https://www.youtube.com/channel/UCASM0cgfkJxQ1ICmRilfHLw', style: '幽默宏观', why: '前对冲基金经理拆解金融热点与华尔街故事' },
  { name: 'The Swedish Investor', platform: 'YouTube', lang: '英文', url: 'https://www.youtube.com/channel/UCAeAB8ABXGoGMbXuYPmiu2A', style: '书单动画', why: '动画速读巴菲特、格雷厄姆、芒格经典好书' },
  { name: 'New Money', platform: 'YouTube', lang: '英文', url: 'https://www.youtube.com/channel/UCvSXMi2LebwJEM1s4bz5IBA', style: '价值分析', why: '经典价值投资框架与全球企业案例拆解' },
  { name: 'How Money Works', platform: 'YouTube', lang: '英文', url: 'https://www.youtube.com/channel/UCkCGANrihzExmu9QiqZpPlQ', style: '商业社会', why: '拆解职场财富、通胀与商业模式真相' },
  { name: '橡树资本备忘录', platform: '博客', lang: '英文', url: 'https://www.oaktreecapital.com/insights/memos', style: '大师长文', why: '霍华德·马克斯亲自撰写，巴菲特每期必读' },
  { name: 'A Wealth of Common Sense', platform: '博客', lang: '英文', url: 'https://awealthofcommonsense.com/', style: '常识数据', why: '用长期历史数据帮普通投资者克服恐慌' },
];
