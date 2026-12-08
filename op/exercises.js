const cargoSetup = `
def quote(volumes, accepts=True, times=None, now=3, departure=8):
    times = times or [(2, 12)] * len(volumes)
    waiting = {str(i): Parcel(str(i), v, a, b)
               for i, (v, (a,b)) in enumerate(zip(volumes, times))}
    bought = []
    def buy(plane):
        bought.append(plane.id)
        return accepts
    loaded = on_plane_offer(now, PlaneOffer("F", 130, departure, 11), waiting, buy)
    return [len(bought), sum(p.volume for p in loaded), sum(p.volume for p in waiting.values())]
`;
const feedSetup = `
def schedule(total=100):
    return dict(type="schedule", flight_id="A", total_volume=total, departure=80)
def cargo(delta, price, ts):
    return dict(type="cargo_update", flight_id="A", delta=delta, price=price, timestamp=ts)
def feed_trace(*events):
    published = []
    feed = FlightMiddleware(lambda rec: published.append(dict(rec)))
    for e in events:
        feed.handle_message(e, now=2)
    return [[r["available_space"], r["price"]] for r in published]
`;
const ordered = {label:"计划先到，再占用 15", exp:[[100,null],[85,120]], expr:"feed_trace(schedule(), cargo(15,120,2))"};
const early = {label:"货运更新先于计划",exp:[[85,120]],expr:"feed_trace(cargo(15,120,2), schedule())"};
const specs = [
{id:"buy", round:"一面", name:"整舱采购", section:"Opticargo · 单航线", file:"round1.py", draft:"r1", starter:"r1start", ref:"r1",
 q:"We buy a whole cargo hold but get paid only for the parcels we carry. Why is our algorithm losing money, and how would you change it?",
 brief:["在一条航线上，你要决定是否买下整舱。已装运货物的单位收入至少是单位舱位成本的 1.3 倍，空舱没有收入。现有版本先调用 buy_plane，再找能装的包裹。请改 on_plane_offer。","包裹不能拆分，只能在可用后的 24 小时内分配；飞机不能已经起飞，到达时间不能晚于包裹的交付期限。失败的购买不应取走包裹。"],
 example:"整舱容量 130，买价 1,300。若只有 40 单位能按时送达，按最低单价 13 只能收 520。先点「运行样例」看旧代码买了几次。结果的三个数依次为：购买调用次数、装运体积、仍在等待的体积。",
 first:"先找 on_plane_offer 里的 if not buy_plane(plane)。哪几行信息是你付款前就能算出来的？",
 hints:[
 ["读懂类和回调","Parcel 和 PlaneOffer 保存数据；waiting 以包裹 ID 为键。buy_plane 是可调用对象，一调用就可能产生真实购买。先读 plane.capacity 和 parcel.volume，不用改两个数据类。","for parcel in waiting.values():\n    print(parcel.id, parcel.volume)"],
 ["先筛，再试装","沿用时间判断。用 remaining 模拟剩余空间，从大到小遍历合规包裹；能放就选，放不下则继续看下一个。试装时不要删除 waiting。","candidates.sort(key=lambda p: p.volume, reverse=True)\nremaining = plane.capacity"],
 ["从样例推门槛","保本要求最低收入 ≥ 整舱成本。一般形式是 1.3 × 实际装入体积 ≥ 整舱容量。恰好保本也允许，别把 77% 写死。","packed = plane.capacity - remaining\nif 13 * packed < 10 * plane.capacity:\n    return []"],
 ["成功以后才改状态","先过门槛，再尝试购买。返回 False 时保留等待池。只有买成时，才逐项移除 selected；不能边遍历 waiting.values() 边删除。","if not buy_plane(plane):\n    return []\nfor p in selected:\n    del waiting[p.id]"]
 ], setup:cargoSetup,cases:[
 {label:"只有 40，不应购买",expr:"quote([40])",exp:[0,0,40]}, {label:"装到 100，恰好保本",expr:"quote([60,40])",exp:[1,100,0]}, {label:"差一个单位",expr:"quote([99])",exp:[0,0,99]}, {label:"两件总体积够，却装不下第二件",expr:"quote([70,70])",exp:[0,0,140]}, {label:"买舱失败，包裹仍在",expr:"quote([100], False)",exp:[1,0,100]}, {label:"交付期限早于到达",expr:"quote([100], times=[(2,9)])",exp:[0,0,100]}, {label:"已超过 24 小时分配窗口",expr:"quote([100], times=[(-22,12)])",exp:[0,0,100]}, {label:"已到起飞时刻",expr:"quote([100], now=8)",exp:[0,0,100]}]},
{id:"merge",round:"二面",name:"合并两类消息",section:"航班行情 · 初版",file:"round2.py",draft:"r2",starter:"r2start",ref:"r2",
 q:"Implement the two message handlers. What assumptions are you making about the feed?",
 brief:["在信息系统和交易引擎之间实现 FlightMiddleware。schedule 给 flight_id、total_volume、departure；cargo_update 给已用舱位的变化 delta、price、timestamp。","本步先按你现场提出的假设练：计划先到，每笔增量只投递一次。把假设写在注释里。计划到达后发布初始记录，后续每次更新也发布一条。"],example:"计划总量 100：先发可用 100、价格 None。随后收到 delta=+15、价格 120：发可用 85、价格 120。样例结果中，每一项是 [可用舱位, 价格]。",first:"在 __init__ 里建一个字典。再看文件末尾的调用：为什么传入 published.append 后，self.publish(record) 就能让引擎收到记录？",
 hints:[
 ["先把一次调用走通","handle_message 已经把两类消息分发到两个方法。self 是同一个中间件对象；放在 self 上的字典会保留到下一次调用。","self.flights = {}"],
 ["给航班建档","在 _handle_schedule 里以 flight_id 为键。一个简单做法是每个值也用字典。保存总舱容、起飞时间和当前已用量；初价为 None。","self.flights[flight_id] = {\n    'total_volume': total, 'departure': departure,\n    'used_volume': 0, 'price': None,\n}"],
 ["增量不是总量","货运更新可能为正，也可能为负。先找同一航班，再加 delta；不要把 used_volume 直接赋为 delta。","flight = self.flights[flight_id]\nflight['used_volume'] += delta\nflight['price'] = price"],
 ["给引擎一份快照","写一个两个 handler 都能调用的发布方法。记录字段包括 flight_id、departure、total_volume、used_volume、available_space、price。新建 dict，别把会继续修改的状态直接当作历史快照。","available = flight['total_volume'] - flight['used_volume']\nself.publish({**flight, 'flight_id': flight_id, 'available_space': available})"]
 ],setup:feedSetup,cases:[ordered,{label:"第二次更新释放 5",expr:"feed_trace(schedule(), cargo(15,120,2), cargo(-5,110,3))",exp:[[100,null],[85,120],[90,110]]}]},
{id:"pending",round:"二面",name:"早到和重复的消息",section:"航班行情 · 现场追问",file:"round2.py",draft:"r2",starter:"r2start",ref:"r2",
 q:"The engine is missing flights it would want to accept. Can you show how that happens and fix it?",
 brief:["沿用上一阶段的代码。现在面试官确认：更新可能早于计划。未建档时不能发布完整快照，也不能丢掉更新。计划到达时补齐状态再发布。","重复计划不能重置用量；本题沿用上次的选择：超订仍发布负的可用舱位。坏消息应被隔离，不能终止整个消息循环。"],example:"A 的更新 +15、报价 120 先到：暂不发布。计划后到、总量 100：第一次发布应是 [85, 120]。同一条计划再来一次，不要重置为 [100, None]。",first:"先看 _handle_cargo 在 flight_id 不存在时做什么。上一阶段的草稿在右侧保留；没写初版，可以先回到「合并两类消息」。",
 hints:[
 ["别让早到事件消失","先在 __init__ 建 self.pending。若找不到航班，保存本次更新并返回；此时尚不知道总舱容。","self.pending.setdefault(flight_id, []).append((delta, price, ts))"],
 ["建档时取回","计划到达时先建当前状态，再消费 pending。处理完后一次发布完整快照。pop 会同时清掉这批挂起记录。","for delta, price, ts in self.pending.pop(flight_id, []):\n    # 更新航班的用量和报价，循环结束后再发布\n    ..."],
 ["区别重复与超订","重复的是计划，不是货运增量。收到重复计划直接返回；若用量超过总量，保留负数给引擎看，而不是截断为零。","if flight_id in self.flights:\n    return"],
 ["把错误隔离到一条消息","在 handle_message 边界检查字段。缺字段或类型错误时记下这条消息的问题，让下一条仍能处理。","except (KeyError, TypeError, ValueError) as exc:\n    logger.warning('Skipping invalid message: %s', exc)"]
 ],setup:feedSetup,cases:[ordered,early,{label:"重复计划不重置用量",expr:"feed_trace(schedule(), cargo(15,120,2), schedule())",exp:[[100,null],[85,120]]},{label:"超订仍发布真实余量",expr:"feed_trace(schedule(), cargo(110,90,4))",exp:[[100,null],[-10,90]]},{label:"坏消息之后还能处理计划",expr:"feed_trace({'type':'cargo_update'}, schedule())",exp:[[100,null]]}]},
{id:"latest",round:"二面",name:"乱序报价与低延迟",section:"航班行情 · 第二次修改",file:"round2.py",draft:"r2",starter:"r2start",ref:"r2",
 q:"Can you avoid replaying every early message? Does the engine always get the correct latest price?",
 brief:["交易引擎在计划到达时需要一条当前快照。若提前来了 k 笔更新，逐条回放会让这一笔计划承担 O(k) 的工作。请改变 pending 的结构。","区分到达顺序和报价的源时间 timestamp。每笔未重复投递的 delta 都要计入，但旧报价不能覆盖新报价。练习约定同一时间戳保留先到的价。"],example:"依次收到 (+10, 120, ts=20)、(+5, 100, ts=10)，最后收到总量 100 的计划。只发布一次：[85, 120]。",first:"把“要累加的东西”和“只保留最新的东西”各写在纸上一行，再决定每个待建档航班需要几个字段。",
 hints:[
 ["压缩需要保留的状态","对同一未知航班，只保留累计 delta、当前价、价格的源时间。合并后就不需要一张越来越长的 list。","used_volume = 0\nprice = None\nprice_ts = None"],
 ["分开两条更新规则","舱位总是加，价格有条件地换。比较的是货运消息里的 ts，不是 handler 参数 now。","state.used_volume += delta\nif state.price_ts is None or ts > state.price_ts:\n    state.price, state.price_ts = price, ts"],
 ["两条路径共用合并逻辑","已建档和未建档的航班都可能收到迟到报价。把上一步放入 CargoState.apply，避免只保护 pending 而漏掉正常路径。","cargo.apply(delta, price, ts)"],
 ["计划到达只取一次","用 pop 取出累计状态并挂到 FlightState 上。样例能检查结果；再看自己的代码，计划分支是否仍有遍历早到消息的循环？","cargo = self.pending.pop(flight_id, None)\n# 没有早到消息时才创建空 CargoState"]
 ],setup:feedSetup,cases:[early,{label:"计划前的迟到旧价",expr:"feed_trace(cargo(10,120,20), cargo(5,100,10), schedule())",exp:[[85,120]]},{label:"已建档后旧价也不能覆盖",expr:"feed_trace(schedule(), cargo(10,120,20), cargo(5,100,10))",exp:[[100,null],[90,120],[85,120]]},{label:"同一时间戳保留先到报价",expr:"feed_trace(cargo(10,120,20),cargo(-5,110,20),schedule())",exp:[[95,120]]}]},
{id:"variance",round:"二面",name:"价格方差与读取窗口",section:"价格指标 · 加题",file:"metrics.py",draft:"metrics",starter:"metricsStart",ref:"metrics",
 q:"A second thread reads the variance of prices recorded since its last read. How would you implement that?",
 brief:["补全 PriceVariance 的 record 和 read_and_reset。本步练同一进程内的两个线程。每次读取返回上次读取以来的总体方差，同时开启新窗口。","本题的复盘约定：空窗口返回 None，一个样本的总体方差为零。更新、读取与清零不能把同一笔价格算到两个窗口，也不能漏掉它。"],example:"先 record(10)、record(14)，第一次读取为 4；再 record(20)，下一次读取为 0；没有写入再读，则返回 None。",first:"先写一个 __init__。每个 PriceVariance 实例应拥有自己的累加器和一把锁，而不是让所有实例共享类变量。",
 hints:[
 ["先算一遍","10、14 的均值是 12。两个偏差平方都是 4，除以样本数 2 得到 4。这里求总体方差，不除以 n−1。","variance = total_sq / count - (total / count) ** 2"],
 ["每笔更新三个数","初始化 count、total 和 total_sq。每收到一次价格就同时更新三个值，避免保存整张价格列表。","self.count += 1\nself.total += price\nself.total_sq += price * price"],
 ["快照和清零不可拆开","from threading import Lock，在 __init__ 设置 self.lock = Lock()。两个方法用同一把实例锁。读取时在锁内一起复制和清零，释放锁后做除法。","with self.lock:\n    n, s, q = self.count, self.total, self.total_sq\n    self.count, self.total, self.total_sq = 0, 0.0, 0.0"],
 ["先处理空窗口","n 为零时直接返回 None。样例检查窗口语义；并发正确性还要看写入和快照是否确实共用同一把锁。","if n == 0:\n    return None\nreturn max(0.0, q / n - (s / n) ** 2)"]
 ],setup:`def windows(*groups):
    metric = PriceVariance()
    out = []
    for group in groups:
        for p in group:
            metric.record(p)
        out.append(metric.read_and_reset())
    return out`,cases:[{label:"空窗口",expr:"windows([])",exp:[null]},{label:"10、14 后读取",expr:"windows([10,14])",exp:[4]},{label:"读取并重置",expr:"windows([10,14],[20],[])",exp:[4,0,null]},{label:"不同的连续窗口",expr:"windows([1,2,3],[3,3])",exp:[2/3,0]}]}
];
