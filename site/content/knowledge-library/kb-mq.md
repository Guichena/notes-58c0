# 中间件

> **面试导读**：这篇讲义和高频榜分工明确——高频榜帮你 2 分钟把核心主干答稳，这里专门顺着面试官的 3～4 轮连环深挖，把**底层存储与零拷贝真相、ISR/HW 截断、事务回查、主从 Reactor、NRT 写入与深分页、线上故障应急排查**彻底讲透。Java 后端面试的绝对火力集中在 **01 Kafka、03 RocketMQ、04 RabbitMQ、08 消息队列选型**，以及高频扩展组件 **05 Netty、06 Elasticsearch、07 Dubbo、02 XXL-Job**；通篇按真实面试问答节奏组织，跳进来既能看懂原理，也能直接照着讲清取舍。

## 本篇包含

01. kafka核心原理
02. xxl-job
03. RocketMQ
04. RabbitMQ
05. Netty
06. Elasticsearch
07. Dubbo
08. 消息队列选型

## 01 kafka核心原理

Kafka 是大厂后端和大数据链路里出现频率最高的消息中间件。面试官问 Kafka，从来不只满足于“高吞吐、有副本、顺序写”，而是喜欢沿着**分区并行上限 → 高吞吐四支柱的底层真相 → 三段式零丢失与 ISR/HW 细节 → 顺序消息毒丸隔离 → Rebalance 风暴与千万级积压应急**一路深挖。

### 核心架构与分区模型

> 💡 **面试官：先从整体聊一下 Kafka 的架构吧，Topic、Partition、Consumer Group 之间到底是什么关系？新版为什么还要去掉 ZooKeeper？**

可以把 Kafka 理解成一个**分布式、可水平拆分的持久化追加日志系统**，核心角色按数据流向串起来就四块：

- **Producer（生产者）**：负责生产消息并按路由策略决定写入哪个分区（指定分区号 → 按 Key 哈希取模 → 无 Key 时采用黏性分区器 Sticky Partitioner 攒批轮换，减少小包碎片）。
- **Broker 与 Topic / Partition**：Broker 是物理服务节点；Topic 是逻辑上的消息分类；**Partition（分区）才是物理存储和并发调度的最小单元**。每个分区本质上是一个只追加写入的有序日志文件，并由多个副本（1 个 Leader 负责对外读写 + 若干 Follower 异步拉取同步）分布在不同 Broker 上实现高可用。
- **Consumer Group（消费者组）**：一组逻辑上共同分摊一个 Topic 消费任务的消费者实例。每个组在 Kafka 内部主题 `__consumer_offsets` 里独立保存自己的消费进度（Offset）。
- **元数据协调层（ZooKeeper → KRaft）**：早期 Kafka 依赖 ZooKeeper 存储 Broker 注册信息、Topic 配置和 Controller 选主；从 Kafka 2.8 引入、3.3 正式生产可用、4.0 彻底移除 ZooKeeper，全面转向内置的 **KRaft（Kafka Raft Metadata mode）**。

```mermaid
flowchart LR
    P["Producer 生产者"] -->|"Key 哈希 / 黏性分区"| T["Topic 逻辑主题"]
    T --> P0["Partition 0 (Leader + Follower)"]
    T --> P1["Partition 1 (Leader + Follower)"]
    T --> P2["Partition 2 (Leader + Follower)"]
    P0 -->|"独占消费"| C1["Consumer 1 (Group A)"]
    P1 -->|"独占消费"| C2["Consumer 2 (Group A)"]
    P2 -->|"独占消费"| C2
    P0 -->|"独立 Offset"| C3["Consumer X (Group B)"]
    P1 -->|"独立 Offset"| C3
    P2 -->|"独立 Offset"| C3
```

**为什么要大费周章去掉 ZooKeeper 改用 KRaft？** 线上大规模集群踩过三个实打实的痛点：
1. **Controller 切主极慢**：以前每当 Controller 节点宕机，新选出的 Controller 必须从 ZooKeeper 全量拉取几十万个分区的元数据，恢复期间集群处于不可调度状态，动辄几十秒甚至几分钟。
2. **元数据双源不一致与运维成本**：既要运维 Kafka 集群又要单独维护一套 ZooKeeper 集群，且两者元数据同步偶尔出现脑裂或延迟。
3. **KRaft 的解法**：把集群元数据本身做成了一个内部高可用日志主题 `__cluster_metadata`，由少数 Controller 节点用 Raft 协议达成一致，其余 Broker 像订阅普通 Topic 一样增量拉取元数据快照——切主直接从秒级压到毫秒级，单集群支撑的分区上限也从十几万跃升到百万级。

> 🔎 **追问1：假设一个 Topic 有 4 个 Partition，同一个 Consumer Group 里部署了 6 个消费者实例，会发生什么？怎么突破并行度限制？**

这里有一条 Kafka 最核心的消费约束：**在同一个 Consumer Group 内，同一个 Partition 在同一时刻只能分配给唯一一个 Consumer 实例。**（如果允许两个消费者同时抢读同一个分区，分区内有序性和 Offset 提交瞬间就会乱套。）

所以 **4 个分区配 6 个消费者，必然有 2 个消费者完全分不到任何分区，处于永久空转（Idle）状态**，白白浪费机器内存和连接资源，消费组的最大并行度上限被死死锁在分区数 4 上。

遇到消费并行度不够，工程上有两条路：
1. **最直接的做法是扩分区数**：把 Partition 扩到大于等于消费者数（注意 Kafka 分区数**只允许调大、不允许缩小**，且单台 Broker 的分区总数不宜超过几千，否则多文件并发写会让磁盘退化成随机写）。
2. **如果当下不能动分区数，或者因为严格保序无法随便扩分区**：就在单个 Consumer 进程内部解耦“拉取线程”和“业务处理线程池”——拉取线程专心从分区拉消息，再按业务主键（如 `orderId`）在内存里哈希分发给 `M` 条单线程内存队列并行处理，或者非保序任务直接交由异步线程池处理（但必须精细控制 Offset 提交，不能提前乱提交）。

> 🔎 **追问2：不同 Consumer Group 消费同一个 Topic 会互相抢消息吗？**

完全不会，而且这正是 Kafka 用一套模型同时兼容**点对点**和**发布/订阅广播**的巧妙之处：
- **组内竞争（点对点）**：多个实例配相同的 `group.id`，它们瓜分不同分区，每条消息在组内只被消费一次，用来横向扩充消费吞吐。
- **组间独立（广播）**：比如订单支付成功事件发到一个 Topic，积分服务配 `group-points`、风控服务配 `group-risk`、数仓同步配 `group-bi`，三个组各自独立推进自己的 Offset，互不干扰，一份消息多方复用。

### Kafka的高吞吐原理

> 💡 **面试官：高频问题了——Kafka 为什么单机就能扛到几十万甚至上百万 TPS？别只念四个名词，把每一层底层到底省了什么开销讲透。**

Kafka 之所以快得反直觉，是因为它从存储、内存、网络到协议层，**处处都在迎合操作系统和硬件的物理特性，把昂贵的随机 I/O、CPU 内存搬运和 JVM GC 全绕开了**。拆开来看有四大支柱：

**第一支柱：磁盘顺序追加写 + Segment 分段淘汰 + 稀疏索引**

很多人对磁盘有偏见，觉得“落盘就一定慢”。其实慢的是**随机寻道**（机械硬盘磁头反复移动，随机写 IOPS 只有几百；SSD 随机写也会引发严重的写放大），而**磁盘顺序追加写**的速度完全是另一回事——现代机械盘顺序写就能跑到数百 MB/s，NVMe SSD 更是高达数 GB/s，甚至快过内存里的随机跳跃访问。Kafka 的分区日志规定新消息永远只能 `append` 到文件末尾，禁止原地修改。

为了防止单个日志文件无限膨胀导致查找和清理瘫痪，每个 Partition 在物理上被切分成多个固定大小（默认 1GB）的 **Segment（段）**，文件名直接用该段第一条消息的全局 Offset 命名（如 `00000000000000000000.log`）。每个 Segment 配套三个文件：
- **`.log`**：真正存消息字节流的数据文件。
- **`.index`**：偏移量**稀疏索引**，默认每写入 `4KB`（`log.index.interval.bytes=4096`，刚好对齐 OS 内存页大小）消息才记录一条 `<相对 Offset, 物理字节偏移>` 映射，而不是每条消息建索引。查某条 Offset 时：**先对 Segment 文件名二分定位到目标段 → 再在 `mmap` 进内存的 `.index` 里二分找到不大于目标 Offset 的最大锚点 → 最后去 `.log` 从该物理位置顺序扫描最多 4KB 直接命中**，复杂度极低且索引体积小到能常驻内存。
- **`.timeindex`**：时间戳索引，支持按时间点快速回溯消费。
- **分段对过期清理的巨大价值**：消息超过保留时间（默认 7 天）或空间上限时，不需要在文件中间做耗时的随机删除，直接按整个 Segment 维度 `unlink` 删文件，几乎零 I/O 抖动。

**第二支柱：重度依赖 OS Page Cache，主动绕开 JVM 堆内存**

Kafka 跑在 JVM 上，却刻意**不在 JVM 堆里缓存海量消息**，而是把缓存全部托付给操作系统的 **Page Cache（页缓存）**，背后有三层硬考量：
1. **杜绝对象膨胀**：同样的消息字节流，放进 Java 对象里光对象头、指针引用和内存对齐就要膨胀 2～4 倍，而 Page Cache 里存的是紧凑的原始二进制字节。
2. **躲开 JVM Full GC 停顿**：如果把几十 GB 消息缓存在堆里，一次 Full GC 停顿几十秒，Broker 直接被集群判定失活摘除。
3. **进程重启缓存依然是热的**：Broker 重启后 JVM 堆里缓存全清零，但只要宿主机没断电，OS Page Cache 里的数据完好无损，服务重启立刻恢复满血吞吐。

写消息时，Broker 只要把字节流写进 OS Page Cache 就能返回（由内核后台线程异步批量刷盘，高可靠交给多副本而不是单机逐条 `fsync`）；而线上实时消费通常紧跟在生产尾部，消费者直接从 Page Cache 命中热数据，**连一次物理读盘都不需要触发**。

**第三支柱：`sendfile` 零拷贝（真正省的是 CPU 拷贝和上下文切换）**

面试里常有人把零拷贝说成“不读磁盘”或“0 次拷贝”，这是错的。**零拷贝真正省掉的是“CPU 参与的数据搬运”和“内核态/用户态上下文切换”。**

对比一次常规的文件发往网卡的流程：
- **传统 `read() + write()` 路径（4 次拷贝 + 4 次态切换）**：
  1. 磁盘 → 内核读缓冲区（Page Cache），**DMA 拷贝**（上下文切换 1：用户态→内核态）。
  2. 内核读缓冲区 → JVM 用户态缓冲区，**CPU 拷贝**（上下文切换 2：内核态→用户态）。
  3. 用户态缓冲区 → 内核 Socket 缓冲区，**CPU 拷贝**（上下文切换 3：用户态→内核态）。
  4. Socket 缓冲区 → 网卡协议栈发送，**DMA 拷贝**（上下文切换 4：内核态→用户态）。
- **Kafka 的 `sendfile` + SG-DMA 路径（2 次 DMA 拷贝 + 0 次 CPU 拷贝 + 2 次态切换）**：
  Kafka 底层调用 Java NIO 的 `FileChannel.transferTo()`，触发 Linux `sendfile()` 系统调用。数据由 DMA 读入内核 Page Cache 后，如果网卡支持 **SG-DMA（Scatter-Gather DMA）**，内核根本不会把消息内容拷进用户态，甚至也不拷进 Socket 缓冲区，而是只往 Socket 缓冲区追加极轻量的**数据描述符（内存地址 + 长度）**，网卡的 DMA 引擎顺着描述符直接从 Page Cache 把字节流抽走发上网络！如果数据本来就在热 Page Cache 里，连第一步读盘 DMA 都省了，**全程 0 次 CPU 拷贝，CPU 彻底解放出来去处理更多网络请求**。

**第四支柱：端到端批量打包（Batch）与流式压缩**

单条小消息逐条走网络，90% 的时间都浪费在 TCP 报文头和网络 RTT 上。Kafka Producer 内部维护了一个按分区隔离的缓冲池 `RecordAccumulator`，由两个核心参数共同决定何时整批发出：
- **`batch.size`**（默认 16KB，高吞吐常调至 64KB～256KB）：某个分区攒够这么大，Sender 线程立刻发走。
- **`linger.ms`**（默认 0ms，高吞吐常调 5～20ms）：哪怕还没攒满 `batch.size`，只要超过等待时长也立刻发出，避免低流量时延迟太高。

整批消息在 Producer 端按 **LZ4 / Snappy / Zstd**（兼顾高压缩率与低 CPU 消耗，线上一般不用太吃 CPU 的 Gzip）整包压缩后，**以压缩态一路贯穿“网络发送 → Broker 直接落盘 → 消费者拉取”全链路**，Broker 端基本原样保存不反复解压重压，直到 Consumer 拉到本地才解压，把网络带宽和磁盘写入量直接砍掉 3～5 倍。

> 🔎 **追问1：如果集群开启了 SSL/TLS 加密传输，Kafka 的 `sendfile` 零拷贝还能用吗？**

**常规情况下会退化失效。** 因为应用层 TLS 加密需要 CPU 读取明文数据做对称加密运算再生成密文，数据必须先回到用户态走完加密流程才能发给 Socket，没法让内核直接把磁盘/Page Cache 里的明文原封不动送到网卡。所以很多大厂在高吞吐内网链路中会优先依赖 VPC 网络隔离而非全链路软件 TLS，或者在支持硬件卸载/内核态 kTLS 的环境里再评估加密代价。

> 🔎 **追问2：Kafka 写盘依赖 OS 异步刷盘，不怕单机突然断电丢内存里的脏页吗？**

单靠一台机器肯定怕，**Kafka 的设计哲学是用“多副本跨机冗余”替代“单机昂贵的同步 `fsync`”**。只要配齐 3 副本跨机架部署 + `acks=all` + `min.insync.replicas=2`，单台机器突然拔电源，另一台甚至两台机器的内存和磁盘上已经稳稳存着同样的数据，立刻选主顶上，既保住了不丢数据，又避开了每次写入死等磁盘 `fsync` 的性能断崖。

### 消息的可靠性

> 💡 **面试官：核心交易链路要求消息绝对不能丢，Kafka 怎么从头到尾保证可靠性？生产端配一个 `acks=all` 就万事大吉了吗？**

**绝对不行！只配 `acks=all` 是面试里最经典的“半吊子答案”，真到了线上照样会丢数据。** 可靠性必须按**“生产端 → Broker 存储与副本端 → 消费端”三段式**连环锁死，缺一环都不闭环：

**第一段：生产端（发得稳、不丢在半路）**
1. **禁止“发完不管（fire-and-forget）”**：必须用带异步回调的 `send(record, callback)` 或同步 `send().get()`，失败时明确走重试、本地落库补偿或告警。
2. **正确理解 `acks` 三档语义**：
   - `acks=0`：发进本机网络缓冲就当成功，不等 Broker 确认，吞吐最高但丢消息概率最大。
   - `acks=1`：只要分区 Leader 写入自己的 Page Cache 就返回成功。风险在于 Leader 刚回 ACK 还没同步给 Follower 就宕机，新主上位直接丢失这批数据。
   - `acks=all`（等价 `-1`）：Leader 必须等到 **ISR（同步副本集合）里全部副本**都同步成功才返回 ACK。
3. **开启重试与生产幂等**：设置 `retries=Integer.MAX_VALUE`（靠 `delivery.timeout.ms` 兜底总超时，如 2 分钟），同时开启 `enable.idempotence=true`（确保重试不产生重复消息且单分区不乱序）。

**第二段：Broker 存储与副本端（堵死 `acks=all` 静默退化的漏洞）**
1. **为什么单配 `acks=all` 依然会丢数据？** 假如某时刻网络抖动，所有 Follower 都同步超时被踢出了 ISR，**此时 ISR 里只剩下 Leader 自己一个光杆司令**！你配的 `acks=all` 在那一刻静默退化成了 `acks=1`——只要这唯一一台 Leader 挂掉，客户端明明收到了成功回执，数据却永久丢失！
2. **黄金组合配置**：
   - **`replication.factor >= 3`**：至少 3 副本跨物理机/机架部署。
   - **`min.insync.replicas >= 2`**：硬性规定 ISR 里至少要有 2 个同步副本存活才允许写入；一旦 ISR 跌破 2 个，Broker 直接拒绝写入并抛出 `NotEnoughReplicasException`，宁可短暂报错触发上游降级，绝不假装成功再丢数据。
   - **`unclean.leader.election.enable = false`**：严禁把早就落后、不在 ISR 里的 Follower 强行推举为新主（宁可分区短暂不可用等同步副本恢复，也绝不脏选主抹掉已提交消息）。

**第三段：消费端（先干活落库、再提交位点）**
1. **坚决关闭自动提交 `enable.auto.commit = false`**：自动提交是客户端每隔 5 秒后台悄悄提交上一次 `poll()` 拉回来的最大 Offset。假如刚拉回来 100 条消息，业务才处理到第 20 条，后台把 100 的位点提交了，紧接着进程 OOM 重启——剩下 80 条就再也拉不到了，直接丢业务数据。
2. **手动提交正确姿势**：严格保证“业务逻辑落库提交成功 → 再执行 `commitSync()`”（或者正常循环用非阻塞 `commitAsync()` 提速，并在进程优雅关闭钩子和 Rebalance 监听器 `onPartitionsRevoked` 里用 `commitSync()` 兜底）。
3. **异步多线程消费的致命隐藏坑**：很多工程为了提速，把 `poll()` 拉回来的消息扔进内存业务线程池并行跑。此时**绝对不能在 `poll` 线程扔完任务就直接提交整个批次的 Offset**！举个例子：消息 101 处理慢还在跑，消息 102 跑完了，如果此时提交了 102，进程突然挂掉，101 就永久漏掉了。正确做法是维护每个分区**连续已完成的最大安全位点前缀（Contiguous Safe Offset Prefix）**，只提交前面全部成功的连续区间。

| 环节 | 核心配置 / 动作 | 防住的故障场景 |
| :--- | :--- | :--- |
| **Producer 端** | `acks=all` + 回调兜底 + `enable.idempotence=true` | 丢包未送达、网络抖动误判、重试重复写入 |
| **Broker 端** | `replication.factor=3` + `min.insync.replicas=2` + `unclean.leader.election.enable=false` | 单机宕机、`acks=all` 退化为单副本、落后副本脏选主 |
| **Consumer 端** | `enable.auto.commit=false` + 业务落库后手动提交 + 消费幂等 | 未处理完就提交漏消费、提交前宕机重复消费 |

> 🔎 **追问1：详细讲讲 ISR、LEO、HW（高水位）是怎么协同工作的？Leader 切主时怎么防止消费者读到未提交的数据，又怎么防止日志截断丢数？**

把这三个核心指针的关系理清，副本一致性就彻底通了：
- **ISR（In-Sync Replicas）**：紧跟 Leader 同步进度的副本集合。如果某个 Follower 超过 `replica.lag.time.max.ms`（默认 30 秒）没有发 Fetch 请求或一直追不上 Leader 的最新偏移量，就会被踢出 ISR；追平后再自动回归。
- **LEO（Log End Offset）**：每个副本下一条待写入消息的偏移量（即当前最大位点 + 1），Leader 和每个 Follower 各自维护自己的 LEO。
- **HW（High Watermark，高水位）**：**当前 ISR 中所有副本 LEO 的最小值**。消费者拉消息时，Broker 严格限制**只能看到 HW 之前的已提交消息**；处于 `[HW, Leader LEO)` 区间内的消息说明还没同步完整个 ISR，对消费者完全不可见，避免新主上位后出现“刚才读到了、切主后消失了”的幽灵数据。

**进阶原理（Leader Epoch 解决 HW 截断 Bug）**：早期的 Kafka 只靠 HW 在副本重启恢复时把超出 HW 的日志截断。但存在一个隐蔽漏洞：Follower 更新自己的 HW 要靠**下一轮 Fetch 响应**才能拿到 Leader 最新的 HW。如果刚写完一批数据，Leader 已经把数据同步给了 Follower、也给客户端回了 ACK，但 Follower 还没来得及收到下一轮更新后的 HW 就一起重启了，重启后 Follower 拿旧 HW 一截断，已提交的数据就被截丢了，甚至造成新老主日志分叉。

Kafka 0.11 引入了 **`Leader Epoch`**（一个单调递增的任期编号 + 该任期起始 Offset）。每当选出新主，Epoch 加 1。Follower 恢复时不再傻傻按本地旧 HW 截断，而是带着自己的 Epoch 去问新 Leader：“我这个任期最后一条合规位点在哪？”新 Leader 精准返回边界，彻底根除了日志截断丢失和主从数据分叉的问题。

> 🔎 **追问2：上面那套配置实现了“至少一次（At-Least-Once）”，那重复消费怎么防？`enable.idempotence=true` 能彻底消除重复吗？**

**不能！** 面试里一定要分清生产端去重和消费端幂等的边界：
- **生产端重复与防线**：Producer 发完消息，Broker 已经落盘，但回传 ACK 时网络超时，Producer 重试导致同一条消息被写两次。开启 `enable.idempotence=true` 后，Broker 会给每个 Producer 分配唯一 `PID`，Producer 给每条发往同一分区的消息打上单调递增的 `SequenceNumber`；Broker 在内存里缓存 `<PID, Partition>` 最近 5 个批次的序列号，收到重复序号直接静默去重。**但它只保“单次会话、单分区”内不重**——Producer 进程重启后 PID 会换新，且跨分区/消费端重启引发的重复它管不了。
- **消费端重复（不可避免）**：Consumer 刚把订单写进 MySQL，还没来得及 `commitSync` 就发生 Rebalance 或断电重启，重启后从老 Offset 重拉，必然重复消费。
- **真正的终极防线在业务消费端幂等**：
  1. **MySQL 唯一索引 + 同事务落去重表**：以业务唯一标识（如 `order_no + event_type`）建唯一约束，或者在同一个本地数据库事务里写业务表并向 `mq_consumed_log(msg_key UNIQUE)` 插一条记录，冲突捕获 `DuplicateKeyException` 直接判定已消费成功并提交位点。
  2. **状态机 CAS 更新**：比如支付回调更新订单状态时写 `UPDATE t_order SET status='PAID' WHERE order_no=? AND status='UNPAID'`，靠影响行数天然过滤重复消息。

### Kafka的消息顺序与毒丸隔离

> 💡 **面试官：订单的“创建 → 支付 → 发货”必须严格按顺序消费，Kafka 怎么保证？如果“创建”那条消息失败重试了，后面“支付”先消费了怎么办？**

Kafka 的顺序保证要从“生产路由、网络传输、消费模型”三个环节一起卡死，漏掉哪一环都会乱序：

1. **生产端按业务键路由到同一分区**：Kafka 天然只保**单 Partition 内有序**，多分区之间并发消费必然无序。把 `orderId` 当作消息的 `Key` 传入，默认分区器按 `murmur2(key) % partitionCount` 计算，确保同一笔订单的所有状态事件必定落入同一个 Partition。
2. **堵死生产端“网络重传乱序”坑**：如果允许同一连接并发在途发多个批次（`max.in.flight.requests.per.connection > 1`），且没开幂等，第 1 批发送失败重试时，第 2 批可能先写进 Broker 导致乱序！**解法**：开启 `enable.idempotence=true` 且保持 `max.in.flight.requests.per.connection <= 5`（Kafka Broker 会在内存里校验最近 5 个在途请求的序列号，严格按序落盘；老版本不开幂等则必须设为 `1`）。
3. **消费端保序 + 进程内并发提速**：消费端单线程拉取分区后，如果直接丢进普通多线程池，后拉出来的“支付”可能比“创建”先跑完，彻底乱序。正确做法是**进程内二次哈希分桶**：在内存里开 `M` 条单线程工作队列，按 `Math.abs(orderId.hashCode()) % M` 分发，**保证同一 `orderId` 永远进同一条队列串行执行**，同时不同订单并发跑，吞吐瞬间放大 `M` 倍。

**高频进阶坑：遇到无法恢复的“毒丸消息（Poison Pill）”怎么处理才不乱序、也不堵死整条分区？**

很多候选人一被问到失败处理，脱口而出“丢进死信队列跳过”或“死循环重试”，这两种在顺序消费里都会出事故：
- 如果把“创建订单”直接丢进死信跳过，紧接着消费“支付成功”，就会因为订单表还没落库而连锁报错甚至产生悬挂账务；
- 如果死循环卡死重试，这一条脏数据会把同一分区里其余 99.9% 的正常订单全部卡死，引发严重积压。

**生产级解法——有限重试 + 实体级熔断隔离表（Entity-Level Quarantine）**：
1. 单条消息本地带退避重试 3 次仍失败时，**不在 MQ 层阻塞分区**；而是在本地事务里把该 `orderId` 写入 Redis/DB 的**挂起黑名单（`status = SUSPENDED`）**，同时把这条失败消息落入 `mq_order_quarantine` 隔离表，然后正常推进 MQ 位点。
2. 此后消费端每收到一条消息，先轻量查一下该 `orderId` 是否在 `SUSPENDED` 名单里：如果命中，**绝不执行业务逻辑，直接按到达顺序追加进同一张隔离表**并提交位点。这样同分区的其他正常订单完全丝滑放行！
3. 监控触发告警，人工或修复脚本解决脏数据根因后，按隔离表的自增序号把该 `orderId` 的事件流原样按序重放完毕，再解除挂起。

> 🔎 **追问：如果严格保序的 Topic 扛不住流量了，要从 4 个分区在线扩容到 8 个分区，怎么防止扩容瞬间发生乱序？**

直接在线 `alter` 扩分区绝对会乱序：因为分区数一变，`hash(orderId) % 4` 变成 `hash(orderId) % 8`，同一个订单的老消息还在旧分区里排着队，新消息已经发到新分区里被另一个消费者提前抢着消费了！

严格保序业务的扩容规范是**双 Topic 平滑切换**：新建一个 8 分区的新 Topic → 生产者统一切写新 Topic（此时消费者先只消费旧 Topic，新 Topic 短暂缓冲几秒到几十秒） → 监控确认旧 Topic 所有分区的积压 `Lag` 彻底归零后 → 消费者再切到新 Topic 启动消费；如果业务允许极短窗口乱序，也可以在消费端基于业务递增版本号 `seq_no` 做短窗口缓冲重排。

### 消费者组、Rebalance 风暴与消息堆积排查

> 💡 **面试官：线上突然报警消费延迟飙升、消费端日志满屏都在 Rebalance，你遇到过 Rebalance 风暴吗？最隐蔽的诱因是什么，怎么根治？**

**Rebalance（重平衡）**指的是消费者组成员或订阅分区发生变化时，Group Coordinator 重新分配“哪个消费者负责哪个分区”的过程。在经典的 Eager 协议下，一旦触发 Rebalance，**整个消费者组会 STW（全员暂停消费）**，等全员归还分区、重新握手分配后再恢复；如果 Rebalance 停不下来反复触发，整个组就会陷入“停消费 → 重分配 → 刚拉一点又超时 → 再停消费”的 **Rebalance 风暴**，吞吐直接归零。

**线上最隐蔽、最常坑惨人的头号元凶：把心跳超时 `session.timeout.ms` 和拉取处理超时 `max.poll.interval.ms` 搞混了！**

- Kafka 客户端有**两条独立的超时红线**：
  1. **后台心跳线程（管“进程活没活着”）**：由 `heartbeat.interval.ms`（默认 3s）和 `session.timeout.ms`（默认 45s）控制。只要进程没宕机、没长时间 Full GC，后台线程就会一直发心跳。
  2. **业务主线程拉取间隔（管“业务卡没卡死”）**：由 **`max.poll.interval.ms`（默认 5 分钟）**控制——计算的是**连续两次调用 `consumer.poll()` 之间的最大间隔**。
- **风暴是怎么雪崩的？** 假如你配了 `max.poll.records=500`，下游突然变慢导致每条处理 0.8 秒，整批 500 条跑完要 400 秒，超过了 5 分钟上限！此时就算后台心跳一直正常，Broker 也会判定该消费者活锁假死，强行将其踢出组触发 Rebalance！等它辛辛苦苦跑完 500 条准备提交位点时直接抛出 `CommitFailedException`，提交失败；接盘的新消费者又从老位点把这 500 条重拉一遍，再次超时被踢——无限死循环！

**根治 Rebalance 风暴的四板斧**：
1. **压低单次拉取量 + 留足时间余量**：按最坏单条耗时反推，把 `max.poll.records` 从默认 500 调小到 50 甚至 20，同时把 `max.poll.interval.ms` 留足安全余量，确保 `max.poll.records × 单条最坏耗时 << max.poll.interval.ms`。
2. **长耗时任务用 `pause()` / `resume()` 保活**：如果遇到单条任务本身就要跑几分钟（比如导出大文件、调慢模型接口），千万别死等跑完才 `poll()`。拉到消息后把任务丢进异步线程，主线程立即调用 **`consumer.pause(partitions)`** 暂停拉新数据，然后**以短间隔循环调用 `consumer.poll(Duration.ofMillis(100))`** 持续向 Broker 报平安续租约（此时不会拉回新消息，只是保活），等后台任务执行完再手动提交位点并调用 **`consumer.resume(partitions)`** 恢复拉取！
3. **切换增量协作重平衡 + 静态成员资格**：把分区分配策略从默认 `RangeAssignor` 换成 **`CooperativeStickyAssignor`**——重平衡只剥离必须迁移的那少数几个分区，其余分区照常消费不再全局 STW；同时为每个实例配置固定的 **`group.instance.id`**（静态成员），滚动发布重启时只要在 `session.timeout.ms` 内回来，直接原样复用旧分区，**0 次 Rebalance**。
4. **治理消费端 GC 停顿**：监控 JVM Full GC，避免 STW 停顿超过 `session.timeout.ms` 导致心跳断联。

> 🔎 **追问：如果线上已经积压了几千万条消息，而且消费者实例数已经和分区数 1:1 顶满了，怎么紧急止血？**

线上遇到千万级积压，最忌讳慌了神盲目重启或乱调参数，应该按四步有序止血：

1. **先查清真正卡点，绝不盲目扩容**：先看监控确认是上游流量洪峰，还是消费端代码出现死循环/锁竞争、下游 MySQL 慢 SQL/死锁、或者频繁 Rebalance。**如果卡在下游数据库，先修慢 SQL 或降级非核心写库**；否则盲目加消费并发只会把下游彻底打瘫。
2. **如果消费者数 < 分区数**：直接横向扩容消费实例，先补齐到与分区数 1:1。
3. **如果消费实例已经等于分区数（经典应急迁移方案）**：因为直接扩原 Topic 分区可能破坏顺序或需要调整上下游，最快的止血绝招是**临时中转放大并行度**——
   - 临时新建一个 **10 倍分区数的新 Topic**（比如原 6 分区 → 新建 60 分区）；
   - 写一个极轻量的**临时转发程序**，替换原消费逻辑，什么业务都不干，只负责全速从老 Topic 批量拉出来再均匀转发到 60 分区的新 Topic（无重 IO，秒级能跑几十万 TPS）；
   - 同时起 **60 个真正的业务消费实例**并行消费这个新 Topic，把原本要消化半天的积压压到十几分钟清完，清零后再平滑切回原链路。
4. **允许丢弃的过期日志/监控类数据**：跟业务方确认后，可直接用 `kafka-consumer-groups.sh --reset-offsets --to-latest` 跳过过期积压，先保实时链路恢复，事后离线脚本回溯补数。

---

## 02 xxl-job

分布式任务调度在后台对账、订单巡检、异步补偿、海量报表批处理中几乎是标配。面试官聊 XXL-Job，基本跳过“怎么配注解”，直接拷打：**多台调度中心怎么防重复调度、5 秒时间轮怎么扛并发、2000 万条大表分片怎么写不漏不重、任务跑超时怎么处理阻塞与幂等。**

### 核心架构与调度中心/执行器分离设计

> 💡 **面试官：为什么微服务项目里通常不用 Spring 自带的 `@Scheduled` 或老牌 Quartz，而用 XXL-Job？它的架构是怎么设计的？**

先说痛点对比：
- **Spring `@Scheduled`**：单机内存触发，微服务一旦多实例部署，同一个定时任务会在 3 台机器上同时跑 3 遍（要自己手搓 Redis 分布式锁兜底），而且没有统一可视化后台、改 Cron 必须改代码重启、没有日志追踪与失败告警。
- **Quartz 集群模式**：虽然靠 JDBC 数据库表锁实现了多节点互斥，但致命短板有两个——一是**调度逻辑和业务代码耦合在同一个 JVM 里**，重任务会拖慢调度线程甚至互相抢占线程池；二是所有节点靠高频轮询抢占数据库表级/行级悲观锁，任务数一上千数据库锁竞争极重，且原生缺少平台化的路由、分片和监控管理。

**XXL-Job 的破局核心：调度中心（Admin）与执行器（Executor）彻底物理分离。**

- **Admin 调度中心（大脑）**：纯粹的轻量调度器，只管“到点触发、按路由选哪台执行器、记录调度日志、失败重试和发告警”，**完全不执行任何重业务逻辑**，支持无状态集群部署（多台 Admin 共享同一个 MySQL）。
- **Executor 执行器（手脚）**：集成在业务微服务中，内嵌一个轻量的 Netty HTTP 服务器。启动后每 30 秒自动向 Admin 心跳注册自身 IP 和端口（Admin 后台线程清理超过 90 秒失联的僵尸节点）；接到 Admin 发来的 HTTP 调度指令后，**立刻返回“收到指令”的响应**（不阻塞 Admin 线程），把任务放进本地工作线程异步跑完，再异步回调 Admin 上报最终执行状态和日志。

```mermaid
flowchart LR
    DB[("MySQL 元数据 & 锁表")] <-->|"FOR UPDATE 抢锁 + 5s 预读"| Admin["Admin 调度中心集群"]
    Admin -->|"写入 0~59s 刻度槽"| Ring["内存时间轮 ringData"]
    Ring -->|"快慢隔离线程池 HTTP 触发"| E1["Executor 执行器 1"]
    Ring -->|"分片广播 / 路由策略"| E2["Executor 执行器 2"]
    E1 -->|"异步回调执行结果"| Admin
    E2 -->|"异步回调执行结果"| Admin
```

### 数据库行锁抢占与 5 秒预读时间轮原理

> 💡 **面试官：Admin 调度中心为了高可用一般会部署多台，怎么保证同一个定时任务到点时不会被多台 Admin 重复触发？它底层的时间轮又是怎么工作的？**

这是 XXL-Job 源码最见功力的设计，靠 **一把 MySQL 悲观行锁 + 两个协同后台线程（`scheduleThread` 与 `ringThread`）** 把数据库压力卸载到了内存里：

1. **MySQL 悲观行锁实现多 Admin 互斥**：
   - `scheduleThread` 每次扫描前先关闭自动提交（`conn.setAutoCommit(false)`），执行 `SELECT * FROM xxl_job_lock WHERE lock_name = 'schedule_lock' FOR UPDATE`。
   - 借助 InnoDB 行级独占锁，确保同一时刻整个 Admin 集群里**只有一台节点**能进去扫描并领取待触发任务，彻底杜绝多台 Admin 同时读出同一任务重复下发。
2. **一次预读未来 5 秒的任务，分三种情况处理**：
   - 拿到锁的 Admin 查出 `trigger_next_time <= now + 5000`（未来 5 秒内到期）的一批任务（上限受快慢线程池并发数换算的 `preReadCount` 控制）：
     - **情况 A：已经过期超过 5 秒**（比如曾宕机重启）：根据任务配置的过期策略处理——`DO_NOTHING` 直接跳过，或 `FIRE_ONCE_NOW` 立即补触发一次，然后重算下一次触发时间。
     - **情况 B：过期在 5 秒以内**：立刻丢给触发线程池执行一次；如果顺带算出的下一次触发时间也落在接下来的 5 秒内，直接推进时间轮。
     - **情况 C：未来 5 秒内即将到期（最常态）**：算出它精准的触发秒数 `ringSecond = (trigger_next_time / 1000) % 60`，**把 `jobId` 塞进内存时间轮 `ringData`（一个 `Map<Integer, List<Integer>>`，共 60 个秒槽）**，随即在数据库里更新该任务的 `trigger_next_time` 为下一次触发时间，**马上 `commit` 提交事务释放行锁**！
3. **`ringThread` 秒级精准派发 + 快慢线程池隔离**：
   - 另一条守护线程 `ringThread` 每秒整点对齐唤醒，从 `ringData` 里取出**当前秒和前一秒**（多扫前一秒是为了兜底 GC 抖动跳过刻度，防止漏触发）的所有 `jobId`，交给触发线程池向执行器发起 HTTP 调用。
   - **快慢隔离保护**：Admin 内部准备了 `fastTriggerPool`（快池）和 `slowTriggerPool`（慢池）。如果某个任务在 1 分钟内连续 10 次触发请求耗时超过 500ms，就会自动被降级扔进慢线程池，**防止某个假死的执行器拖垮整个调度中心所有正常任务**！

一句话总结这套架构的精妙之处：**把高频的精确秒级触发放到无锁的内存时间轮里跑，把数据库行锁的持有时间压缩到几十毫秒的批量预读里**，既保住了集群绝不重复调度，又扛得住成千上万任务的高频并发。

### 路由策略、分片广播与阻塞治理

> 💡 **面试官：现在有一张 2000 万条数据的账单表，要求凌晨 30 分钟内全部核对完，用 XXL-Job 怎么拆？分片广播代码怎么写才能不漏、不重、还不把数据库扫崩？**

XXL-Job 提供了十种路由策略，日常单节点任务最常用的是**轮询**、**故障转移（Failover，逐个心跳探活挑第一个健康节点）**、**忙碌转移（Busyover，查执行器空闲状态）**和**一致性 Hash**；但面对千万级大表批处理，单台执行器根本扛不住，必须用**分片广播（`SHARDING_BROADCAST`）**。

**分片广播的核心机制**：到点触发时，Admin 会给该执行器集群下的**全部在线实例**同时发一次调度请求，并给每台机器分配两个参数——**`shardIndex`（当前机器分片号，从 0 开始）**和**`shardTotal`（在线执行器总台数）**。比如有 4 台机器，它们分别收到 `(0, 4)`、`(1, 4)`、`(2, 4)`、`(3, 4)`。

**业务 SQL 切分的坑与正确写法**：
- **常见错误写法**：直接 `SELECT * FROM t_bill WHERE MOD(id, 4) = 0 LIMIT 1000000, 1000`——`MOD(id, 4)` 放在 `WHERE` 里会让主键索引失效引发全表扫，再加上深分页 `LIMIT offset`，数据库瞬间打满 CPU！
- **生产正确写法**：用**主键游标滚动分页 + 分片过滤**（或者如果本身已按 `user_id` 分库分表，直接按 `tableIndex % shardTotal == shardIndex` 整张物理表精准认领，连取模扫描都省了！）：

```java
@XxlJob("reconcileBillShardingJob")
public void reconcileBillShardingJob() {
    int shardIndex = XxlJobHelper.getShardIndex();
    int shardTotal = XxlJobHelper.getShardTotal();
    long lastId = 0L;
    int batchSize = 1000;

    while (true) {
        // 借助主键索引按 id > lastId 顺序小步推进，避免深分页 OFFSET
        // SQL 示例: SELECT * FROM t_bill WHERE id > #{lastId} AND bill_date = #{bizDate}
        //          AND MOD(id, #{shardTotal}) = #{shardIndex} ORDER BY id ASC LIMIT #{batchSize}
        List<Bill> batch = billMapper.scanByShard(lastId, bizDate, shardIndex, shardTotal, batchSize);
        if (batch.isEmpty()) {
            break;
        }
        for (Bill bill : batch) {
            processBillIdempotently(bill);
            lastId = bill.getId();
        }
    }
    XxlJobHelper.log("分片 {}/{} 对账完成，最大处理 ID={}", shardIndex, shardTotal, lastId);
}
```

> 🔎 **追问1：如果上一次定时任务跑得太慢还没结束，下一次调度时间又到了，XXL-Job 怎么处理？三种阻塞策略怎么选？**

Executor 内部为每个 `jobId` 单独维护一条工作线程和一个 `LinkedBlockingQueue` 任务队列，当新调度抵达但老任务还在跑时，按配置的**阻塞处理策略**执行：
1. **单机串行（`SERIAL_EXECUTION`，默认）**：新调度进入 FIFO 队列排队，等前一次跑完再顺序跑。**风险**：如果任务执行周期长期大于调度间隔，队列会无限积压拖垮内存。
2. **丢弃后续调度（`DISCARD_LATER`）**：检测到任务正在运行，直接丢弃这次新触发并上报失败。**最适合高频巡检、缓存预热、定时同步类任务**——上一轮还没刷完，没必要叠着再排十轮。
3. **覆盖之前调度（`COVER_EARLY`）**：终止旧的工作线程（发 `interrupt` 中断信号），立刻起新线程跑本次调度。**业务慎用**！一来旧任务如果改了一半库强行中断容易留脏状态，二来如果业务代码里没有检查中断标志，旧线程其实根本停不下来，反而变成两个线程并发跑。

> 🔎 **追问2：配了失败重试后，如果网络超时 Admin 以为失败又触发了一次重跑，怎么避免重复发券或重复打款？**

面试里一定要立住一条铁律：**任务调度平台只负责“至少调度一次”，绝不能指望平台保证业务“恰好执行一次”。** 因为网络超时、执行器跑完业务但回调前宕机、分片执行中途某台节点重启重新分片，都会导致同一批数据被重跑。

工程兜底三件套：
1. **任务级幂等流水**：用“业务批次号 + 数据唯一 ID”建唯一约束或状态位（如 `reconcile_status = 0 -> 1` CAS 更新），重复扫到同一条记录直接跳过。
2. **断点续跑（Checkpoint）**：超大批处理任务每处理完一批把 `lastId` 和分片状态写进数据库或 Redis，一旦中途某台执行器崩溃，人工介入或补偿重跑可以快速跳过已处理区间。
3. **失败告警与超时止损**：给关键任务配好合理的“任务超时时间”与邮件/钉钉/企微告警，核心对账、补偿任务的静默失败危害往往不亚于线上主链路报错。

---

## 03 RocketMQ

在 Java 互联网与电商、金融交易系统里，RocketMQ 是最常用来承载**订单、支付、库存、权益**这类核心业务消息的中间件。面试官问 RocketMQ，最喜欢把它和 Kafka 对着问：为什么不用 ZK、为什么上万 Topic 还不掉吞吐、事务消息回查查什么、4.x 和 5.x 延迟消息怎么做。

### NameServer 去中心化架构与 CommitLog 存储权衡

> 💡 **面试官：RocketMQ 为什么不用 ZooKeeper 做协调中心，而单独造了个 NameServer？它底层的 CommitLog 存储模型和 Kafka 最大的架构取舍在哪？**

先看 **NameServer 的去中心化极简哲学**：
- NameServer 集群是**完全无状态、节点间互不同步（AP 倾向）**的路由发现中心。
- 每台 Broker 启动后，每隔 **30 秒**主动向**所有** NameServer 节点发送心跳，汇报自己托管的 Topic 路由信息；如果某台 Broker 超过 **120 秒**没发心跳，NameServer 就把它从路由表里剔除。
- Producer 和 Consumer 每隔 **30 秒**从任意一台 NameServer 拉取最新路由缓存在本地。哪怕所有 NameServer 瞬间全挂，只要 Broker 活着，客户端靠本地缓存依然能照常收发消息（只是感知不到新增或扩缩容的 Broker）。
- 相比 ZooKeeper（强一致 CP 协议、写操作要多数派投票同步、节点多时易成瓶颈），路由元数据本来就允许短暂的秒级最终一致，去中心化 NameServer 代码量只有几千行，极其稳定轻巧。

再看 **RocketMQ 最核心的存储架构权衡：`CommitLog` 全局混合顺序写 + `ConsumeQueue` 逻辑索引**：

```mermaid
flowchart LR
    P["多业务 Producer (上万 Topic)"] -->|"100% 顺序追加写"| CL["CommitLog (单 Broker 全局物理文件, 1GB/个)"]
    CL -->|"后台异步分发 ReputMessageService"| CQ1["ConsumeQueue: TopicA-Q0 (定长 20B 索引)"]
    CL -->|"后台异步分发"| CQ2["ConsumeQueue: TopicB-Q1 (定长 20B 索引)"]
    CL -->|"按 Key 建哈希索引"| IDX["IndexFile (支持按 MsgKey 排查)"]
    CQ1 -->|"1. 先查偏移量 -> 2. 再按偏移读 CommitLog"| C1["Consumer Group A"]
```

- **为什么 Kafka 单机 Topic/分区上千会吞吐雪崩，而 RocketMQ 建上万个业务 Topic 依然稳如老狗？**
  - Kafka 是**每个 Partition 独立写自己的 `.log` 文件**；当单机只有几十个分区时它是顺序写，一旦业务系统建了上千个 Topic、几千个分区并发写入，磁盘磁头在几千个文件之间疯狂来回切换，**顺序写彻底退化成随机写**，吞吐断崖暴跌！
  - RocketMQ 借鉴了数据库 WAL 思想：**不管一台 Broker 上有多少个 Topic、多少个 Queue，所有消息全部统一顺序追加写入同一个物理文件 `CommitLog`**！磁盘永远是 100% 绝对顺序写。
  - 为了让每个 Topic 独立消费，后台线程异步扫描新写进 `CommitLog` 的消息，按 `<Topic, QueueId>` 分发构建极其紧凑的逻辑队列文件 **`ConsumeQueue`**——每条记录固定只占 **20 字节**（`8B CommitLog 物理偏移量 + 4B 消息体长度 + 8B Tag HashCode`），常驻 OS Page Cache。
- **零拷贝取舍差异（`mmap` vs `sendfile`）**：
  - Kafka 选 `sendfile`，数据不进用户态直接上墙发网卡，换来百万级纯流式吞吐，但也因此很难在服务端拆包做复杂消息路由。
  - RocketMQ 选 **`mmap`（内存映射，`MappedByteBuffer`）**，虽然网络发送比 `sendfile` 多一次内核到 Socket 缓冲的拷贝，但消息体对 Broker 进程可见，从而原生解锁了 **Tag 过滤（先在 20B `ConsumeQueue` 里比对 8B `TagHashCode` 过滤掉绝大部分无关消息，回查 CommitLog 时再精确字符串复核防哈希冲突）、SQL92 属性过滤、事务半消息改投、重试与死信队列** 等丰富业务能力。
- **RocketMQ 的读取代价**：消费时是“先读 `ConsumeQueue` → 再按物理偏移跳去 `CommitLog` 读完整消息”的**两跳读取**；实时消费基本都命中 Page Cache 几乎无感，但如果大量消费者同时回溯几天前的冷数据，就会在 `CommitLog` 上产生较多随机读盘，这也是它吞吐略逊于 Kafka 的结构性代价。

> 🔎 **追问：RocketMQ 怎么保证消息不丢？同步刷盘和同步复制在实际生产里怎么组合？**

同样是三端闭环（Producer 同步发或异步带重试 + Consumer 消费成功再回 `CONSUME_SUCCESS` + 业务幂等），重点讲清楚 Broker 端容易被混为一谈的两个维度：
- **刷盘维度**：`ASYNC_FLUSH`（异步刷盘，写进 Page Cache 即返 ACK，性能高） vs `SYNC_FLUSH`（同步刷盘，强刷磁盘 `fsync` 才返 ACK，极安全但性能大跌）。
- **主从复制维度**：`ASYNC_MASTER`（异步复制给 Slave） vs `SYNC_MASTER`（至少一个 Slave 复制成功才返 ACK），以及 4.5+ 基于 Raft 多数派的 **DLedger** / 5.x **Controller 自动主从切换**。
- **生产黄金配置**：绝大多数核心交易集群采用 **`SYNC_MASTER`（或多数派同步复制） + `ASYNC_FLUSH`**！靠跨机器/跨机房副本抗住单机掉电，同时避免同步刷盘带来的 I/O 吞吐暴跌；只有在极少数要求“哪怕机房全断电 0 丢失”且 TPS 不高的账务场景，才开启 `SYNC_FLUSH`。

### 事务消息与两阶段回查全链路

> 💡 **面试官：下单扣完库存，怎么保证“本地数据库提交”和“通知下游发积分/优惠券”最终一致？把 RocketMQ 事务消息的底层实现全链路走一遍。**

如果直接先写 DB 再发 MQ，发 MQ 前服务宕机就会丢消息；如果先发 MQ 再写 DB，写 DB 失败回滚了但下游早就把券发出去了。RocketMQ 原生的 **2PC 事务消息 + Broker 定时回查** 完美解决了这个问题：

```mermaid
sequenceDiagram
    participant P as Producer 生产者
    participant B as Broker (半消息存储)
    participant DB as 本地 MySQL 数据库
    participant C as Consumer 下游消费者

    P->>B: 1. 发送 Half 半消息
    Note right of B: 偷梁换柱写入内部主题 RMQ_SYS_TRANS_HALF_TOPIC，原 Topic 暂存属性中，对消费者不可见
    B-->>P: 2. 返回半消息落盘 ACK
    P->>DB: 3. 执行本地事务 (写订单 + 同事务写事务流水表)
    alt 正常链路
        P->>B: 4. 发送二阶段 Commit 或 Rollback
        Note right of B: 写入 OP_HALF_TOPIC 标记已处理，若 Commit 则还原真实 Topic 投递给消费者
        B->>C: 5. 消费者拉取可见的正式消息
    else 异常断联 (Producer 宕机/超时)
        B->>P: 4b. Broker 定时扫描未决半消息，反向回调 checkLocalTransaction
        P->>DB: 5b. 查本地事务流水表确认最终状态
        DB-->>P: 返回已提交 / 未提交
        P-->>B: 6b. 回复 Commit / Rollback / Unknown
    end
```

这里有三个决定面试深度的核心底层细节：
1. **半消息为什么对消费者不可见？** Broker 收到半消息后，**并没有写入真实业务 Topic 的 ConsumeQueue**，而是把真实的 `Topic` 和 `QueueId` 藏进了消息扩展属性（`REAL_TOPIC`、`REAL_QID`），把消息偷梁换柱存进了系统内部主题 **`RMQ_SYS_TRANS_HALF_TOPIC`**。业务消费者只订阅真实 Topic，所以根本看不见这条未决消息。
2. **为什么还要多一个 `RMQ_SYS_TRANS_OP_HALF_TOPIC` 主题？** 因为 RocketMQ 的 `CommitLog` 是严格顺序追加写、绝不原地修改删除的！当二阶段收到 `COMMIT` 或 `ROLLBACK` 时，Broker 没法去改半消息的状态，只能往另一个系统主题 `OP_HALF_TOPIC` 里**追加一条“该半消息已终结”的操作记录**。如果是 `COMMIT`，再把消息从半消息里读出来、还原真实 Topic 和 QueueId 重新写回 CommitLog 并构建业务 ConsumeQueue，消费者瞬间可见；如果是 `ROLLBACK`，写完 OP 记录就完事，半消息自然过期清理。
3. **Broker 回查怎么触发？** Broker 后台有定时任务持续对比 `HALF_TOPIC` 和 `OP_HALF_TOPIC`，凡是超时还没找到对应 OP 终结记录的半消息，Broker 就会主动向同 Producer Group 里**任意一台存活的 Producer 节点**发起回查（默认最多回查 15 次，超过仍无结果默认丢弃并打告警日志）。

> 🔎 **追问1：回查接口 `checkLocalTransaction` 里应该查什么？能不能为了快去查本地内存 Map 或 Redis？**

**千万不能查内存 Map，也绝对不能只查 Redis 缓存！**
- **查内存必翻车**：发起回查时，当初执行本地事务的那台 Producer 机器可能已经宕机或重启了，Broker 会把回查请求路由给同组的**另一台机器**，本地内存里根本没有记录！
- **只查 Redis 必翻车**：Redis 和 MySQL 没法绑定在同一个 ACID 事务里，可能出现“MySQL 事务回滚了但 Redis 写了标志位”或反向不一致。
- **唯一正解**：**查和业务操作在同一个 MySQL 本地事务里提交的事务流水表（或订单主表状态）！** 同一个数据库事务天然保证了“业务成功 ⇔ 流水存在”。
- **边界细节**：如果查库暂时没查到，**不要立刻草率返回 `ROLLBACK`**——因为此时可能仅仅是原机器上的本地长事务还没提交完！应该先返回 **`UNKNOWN`** 让 Broker 过一会儿再回查，只有明确查到失败状态或超过合理事务窗口后才返回 `ROLLBACK`。

> 🔎 **追问2：用了 RocketMQ 事务消息，如果下游消费一直失败，上游的下单事务会回滚吗？**

**不会！** 这是典型的概念偷换。RocketMQ 事务消息解决的是**“上游本地事务成功 ⇔ 消息一定能可靠投递到 MQ”**的半程一致性，属于异步最终一致方案，不是强一致 XA 事务。一旦消息 `COMMIT` 发出去，上游事务早就落袋为安了；下游如果消费失败，靠 **RocketMQ 自动阶梯重试 → 进死信队列 `%DLQ%` → 监控告警 + 人工/定时补偿** 确保下游最终一定消费成功（且下游必须做消费幂等）。如果业务硬性要求“下游失败上游必须立刻同步回滚”，就不该用异步消息，而要改用同步 RPC 或 TCC/Saga 逆向补偿。

### 延迟消息、重试与死信队列

> 💡 **面试官：电商系统里“下单 30 分钟未支付自动关单”，RocketMQ 的延迟消息在 4.x 和 5.x 版本里底层分别是怎么实现的？**

把两个版本的演进对比讲清楚，面试官立刻知道你不是背过时八股：

- **RocketMQ 4.x（固定 18 个延迟等级）**：
  - 缺点是只支持 18 档预设时间（`1s 5s 10s 30s 1m 2m 3m ... 30m 1h 2h`），没法随心指定“延迟 17 分 20 秒”。
  - **底层巧妙实现**：Broker 拦截带有 `delayTimeLevel` 的消息，把原 Topic/QueueId 存入属性，改投进系统内部主题 **`SCHEDULE_TOPIC_XXXX`**。这个主题正好对应 **18 个 Queue（每个 Queue 管一个固定档位）**！因为同一个 Queue 里每条消息的延迟时长完全相同，所以**先入队的一定先到期（天然单调递增，彻底规避了队头阻塞问题）**。Broker 给每个 Queue 配一个定时任务只扫描队头，时间一到就还原原 Topic 重新写入 CommitLog 投递。
- **RocketMQ 5.x（任意秒级精准定时消息）**：
  - 彻底打破了 18 档限制，支持任意时间戳（默认最长 3 天，可调更大），满足精准预约提醒、自定义倒计时关单等复杂业务。
  - **底层架构**：引入了**持久化时间轮（`TimerWheel`）+ 定时日志（`TimerLog`）**！`TimerWheel` 的每个槽位代表 1 秒，存的是指向 `TimerLog` 链表的偏移量；到期扫描线程按秒指针推进，把对应槽位拉出来的消息恢复原 Topic 投递。如果目标延迟时间超出了时间轮的一圈跨度，则先做一次“滚动重投（Rolling）”等临近了再精准落槽，既省内存又支持重启恢复不丢定时任务。

> 🔎 **追问：RocketMQ 消费失败后怎么流转到重试队列和死信队列？并发消费和顺序消费处理失败有什么区别？**

两种消费模式的处理路径截然不同，面试经常考这个差异：
- **并发消费（`MessageListenerConcurrently`）**：业务抛异常或返回 `RECONSUME_LATER` 时，客户端把消息发回 Broker 存入该消费组专属的重试主题 **`%RETRY%<ConsumerGroup>`**。精妙的是，**重试队列底层直接复用了延迟消息的延迟阶梯**——从第 3 级（10 秒）开始指数级退避（10s → 30s → 1m → 2m ... 2h），默认最多重试 **16 次**！16 次依然失败，Broker 自动将其转入死信队列 **`%DLQ%<ConsumerGroup>`**（死信主题默认权限为 `2` 只写不可读，防止业务误消费，需要运维监控告警并配置专门的死信补偿服务介入）。
- **顺序消费（`MessageListenerOrderly`）**：为了死保同一 Queue 的先后顺序，失败时**绝不会把消息发走走异步重试队列**（否则后面消息先消费就乱序了），而是在本地队列头部暂停等待一小会儿（默认 1 秒）就地重试！因此顺序消费**务必配置最大本地重试次数**并结合前文讲的实体隔离表策略，避免一条永远报错的毒丸消息把整条队列无限卡死。

---

## 04 RabbitMQ

RabbitMQ 是基于 Erlang 开发的 AMQP 协议经典实现，强项不在于硬扛百万级大数据日志流，而在于**极其成熟灵活的 Exchange 路由模型、微秒级低延迟、开箱即用的 Web 运维界面**，在中后台业务解耦、审批通知、规则分发和中小规模电商系统里非常常见。

### Exchange 路由模型与 AMQP 通信机制

> 💡 **面试官：RabbitMQ 的消息模型和 Kafka、RocketMQ 最核心的区别在哪？Exchange、Binding、Queue、Channel 各自负责什么？**

最大的理念差异在于：**Kafka 和 RocketMQ 是“先强调存储和分区消费”，而 RabbitMQ 是“先强调灵活路由，再做队列投递”。**

在 AMQP 协议里，**Producer 永远不会直接把消息塞进 Queue**，而是只管把消息和 `Routing Key` 扔给 **Exchange（交换机）**；Exchange 查自己和各个 Queue 之间建立的 **Binding（绑定规则）**，决定把这条消息复制路由到哪一个或哪几个 Queue 里，最后再由 Consumer 订阅消费。

另外还有一个常考的网络优化概念——**Channel（信道）**：TCP 三次握手和销毁开销极大，且多线程共用裸 TCP 连接会出现帧交错。RabbitMQ 在一条物理 TCP `Connection` 内部虚拟出成百上千条极轻量的逻辑 `Channel`（类似 HTTP/2 多路复用），每个业务线程独享自己的 Channel，既免去了频繁建连开销，又保证了指令隔离与线程安全。

**四种 Exchange 路由类型对比**：
- **`Direct Exchange`（直连）**：要求消息的 `Routing Key` 和绑定关系里的 `Binding Key` **完全精确匹配**，适合定向任务分发或按错误级别（`error`/`warn`）精准投递。
- **`Topic Exchange`（主题通配）**：按点号分隔的单词做模式匹配，**`*` 严格匹配恰好一个单词，`#` 匹配零个或多个单词**（例如 `order.pay.*`、`user.#`），是实际业务里最灵活、用得最多的复杂路由引擎。
- **`Fanout Exchange`（扇出广播）**：**完全忽略 `Routing Key`**，无脑广播复制给绑定在它上面的所有 Queue，不走匹配计算，转发性能最高，适合全员通知、多下游订阅同一事件。
- **`Headers Exchange`（消息头匹配）**：放弃 `Routing Key`，改用消息 Headers 里的多组键值对做匹配（支持 `x-match=all` 全匹配或 `any` 任一匹配），匹配开销大，工程里极少使用。

![](10_中间件_images/RabbitMQ/XWEAb7TyfoxTbUxBVLTc8eRkn8c.svg)

### 消息可靠性与仲裁队列（Quorum Queue）

> 💡 **面试官：RabbitMQ 怎么做到全链路消息不丢？顺便聊聊，为什么官方现在强烈建议用仲裁队列（Quorum Queue）替代老旧的镜像队列？**

RabbitMQ 的可靠性同样按三段严密把关，但每一段都有自己特有的坑：

**第一段：生产端 → Exchange → Queue（Confirm + Return 双保险）**
1. **开启 Publisher Confirm（发布确认）**：生产端开启异步确认回调 `ConfirmCallback`，消息成功抵达 Exchange 并落盘（或被队列接管）后，Broker 异步回传 `ack=true`。
2. **极易漏掉的致命盲区——Confirm 不管路由失败！** 假如你把 `Routing Key` 拼错了，消息顺利到达了 Exchange，但 Exchange 找不到任何匹配的 Queue，**RabbitMQ 默认会直接静默丢弃这条消息，并且 Confirm 依然给你返回 `ack=true`！**
   - **解法**：必须同时开启 **`mandatory=true` + Publisher Return（`ReturnsCallback`）**，路由不到任何队列时把消息退回给生产者并触发告警补偿；或者给 Exchange 配置 **`Alternate Exchange`（备份交换机）**，把所有未匹配上的孤儿消息统一路由进备份队列兜底。

**第二段：Broker 持久化与高可用队列（镜像队列 → 仲裁队列演进）**
1. **三重持久化一个不能少**：Exchange 设 `durable=true` + Queue 设 `durable=true` + 发送每条 Message 时设 `deliveryMode=2`（缺任何一个，Broker 重启后队列或消息就会消失）。
2. **普通集群不等于高可用**：RabbitMQ 普通集群只在节点间同步元数据（交换机、队列定义、绑定表），**消息实体只存放在创建该队列的那一台节点上**！如果那台节点宕机，其他节点根本读不到队列里的消息，只能干等故障节点恢复。
3. **为什么要淘汰老旧镜像队列（Classic Mirrored Queue），全面转向仲裁队列（Quorum Queue）？**
   - **镜像队列的硬伤**：底层是自研主从同步协议，在网络闪断发生**脑裂（网络分区）**时极易出现选主僵局或直接丢失已确认消息；更要命的是，当故障节点重启重新加入集群并同步存量消息时，**会直接阻塞整个队列的读写操作**，导致线上雪崩（RabbitMQ 4.0 已彻底移除镜像队列）。
   - **Quorum Queue（仲裁队列）的优势**：基于 **Raft 共识算法** 实现多节点副本（推荐 3 节点或 5 节点集群），任何一条消息必须写入多数派副本落盘后才返回 Confirm；主副本宕机秒级自动选新主、天然免疫脑裂丢数、新节点追赶日志不阻塞在线读写，而且内置了 `delivery-limit` 防毒丸死循环，是目前生产高可用的唯一推荐选型。

**第三段：消费端手动 ACK 与 `prefetch` 流控**
- **关闭自动 ACK，改手动确认**：业务彻底落库后再 `basicAck`。消费失败时可以 `basicNack` 或 `basicReject`，但**千万别在代码 Bug 导致失败时把 `requeue` 设为 `true`**——消息立刻重回队头，毫秒级无限死循环重投直接把消费节点 CPU 打满！正确做法是在消费端结合 Spring Retry 做有限次本地退避重试，仍失败则 `requeue=false` 打入死信队列。
- **配好 `prefetch` 预取上限（`basicQos`）**：默认 `prefetch=0`（不限流），Broker 会按轮询一口气把几万条消息全推给各个消费者内存缓冲，结果慢机器内存撑爆 OOM、快机器空着没活干；设置合理的 `prefetch`（比如 10～50），Broker 只在消费者未确认数低于阈值时才发新消息，实现真正的“能者多劳”公平分发和消费端背压流控。

### TTL、死信队列与延迟任务的“队头阻塞”坑

> 💡 **面试官：用 RabbitMQ 的“TTL + 死信队列（DLX）”实现订单超时自动取消，这个经典方案在线上会踩什么大坑？怎么彻底解决？**

先把机制说清楚：当队列里的消息满足三个条件之一——**① 被消费者 `reject/nack` 且 `requeue=false`；② 超过 TTL 存活时间；③ 队列达到最大长度 `x-max-length` 被挤出**——它就会变成“死信”，被自动重新投递到该队列绑定的 **死信交换机（`x-dead-letter-exchange`）** 和死信队列中。

很多人借此实现延迟任务：建一个没人消费的缓冲队列，给它绑好死信交换机；消息发进缓冲队列“晾着”，等 TTL 到期自然变成死信流转进真正的业务消费队列。

**这里藏着面试官最爱拷打的深坑——单条消息独立 TTL 的“队头阻塞（Head-of-Line Blocking）”！**

- 如果你是给**整个队列**统一设置固定 `x-message-ttl=30min`，那么队里所有消息过期时间严格单调递增，先来的肯定先过期，不会出问题。
- 但一旦业务需要在**同一条队列里给每条消息单独设置不同的 `expiration`**（比如先发了一条 30 分钟过期的消息 A，紧接着发了一条 5 秒过期的消息 B），**消息 B 根本不会在 5 秒后被消费！** 因为 RabbitMQ 出于性能考虑，**只检测队列最头部的那条消息是否过期**；只要队头的 A 还没熬过 30 分钟，排在后面的 B 哪怕早就超时了，也会被死死堵在后面足足等满 30 分钟！

**两种生产级解法**：
1. **梯度固定队列（无插件最稳妥）**：按常见业务档位建几个独立队列（如 `delay_1m`、`delay_5m`、`delay_30m`），用**队列级统一 TTL**，同队列里绝不阻塞。
2. **安装官方延迟插件 `rabbitmq-delayed-message-exchange`（任意延迟正解）**：把交换机类型声明为 `x-delayed-message`。消息发来后**先不进 Queue**，而是暂存在交换机内部的 **Mnesia 数据库 + Erlang 定时器**里，等每条消息自己的 `x-delay` 倒计时归零，再精准路由进目标队列，彻底消灭队头阻塞。（边界注意：该插件依赖单机 Mnesia 存储且消息过多时定时器开销上升，千万级超大规模延迟任务建议改用 RocketMQ 5.x 时间轮或 DB 分片扫表。）

### 本地消息表（Outbox 模式）实现最终一致

> 💡 **面试官：RabbitMQ 没有 RocketMQ 那种原生的事务消息回查机制，那用 RabbitMQ 怎么保证“写 MySQL 成功”和“发 MQ 成功”的最终一致性？**

工程里最成熟、且**完全不绑定具体 MQ 厂商**的通用方案就是**本地消息表（Transactional Outbox Pattern）**：

1. **同一本地 ACID 事务原子落库**：在业务数据库里建一张 `t_outbox_msg(msg_id, exchange, routing_key, payload, status, retry_count, next_retry_time)`。当业务写入订单主表时，**在同一个 `@Transactional` 本地事务里顺手插入一条状态为 `PENDING` 的消息记录**。要么订单和消息记录一起提交成功，要么一起回滚——从根源上消灭“库写了消息丢了”或“库滚了消息发出去了”。
2. **双通道协同投递（兼顾低延迟与 100% 不丢）**：
   - **快路径**：通过 Spring 的 `TransactionSynchronization.afterCommit()` 注册事务提交后钩子，本地事务一提交就立即异步发送消息到 RabbitMQ；收到 `ConfirmCallback(ack=true)` 后把该条记录状态更新为 `SENT`（正常情况下毫秒级送达）。
   - **兜底补偿路径**：如果快路径发送时正好机器重启或网络闪断，后台定时任务（例如 XXL-Job 每 10 秒扫描一次 `status='PENDING' AND create_time < now - 5s` 的遗漏记录，高并发下也可以用 Canal/Debezium 监听 Outbox 表的 binlog 替代数据库轮询）会自动补发重试；超过最大重试次数触发人工告警。
3. **消费端幂等闭环**：因为快路径和兜底扫描在极端竞态下可能把同一条消息发两遍，消费端按 `msg_id` 做好去重幂等，整条分布式链路就严丝合缝了。

---

## 05 Netty

无论是 Dubbo、RocketMQ、Elasticsearch 还是高并发 IM、API 网关，底层网络通信几乎清一色站在 Netty 肩膀上。面试官考 Netty，最看重你有没有真正理解**原生 NIO 的缺陷、主从 Reactor 线程边界、Netty 零拷贝的三个层次、TCP 拆包解码与心跳机制**。

### 为什么不用原生 Java NIO，Netty 解决了什么痛点

> 💡 **面试官：JDK 本身就自带了 NIO（Selector + Channel + ByteBuffer），为什么几乎所有中间件和网关都要绕一圈用 Netty，而不直接用原生 NIO？**

不是原生 NIO 跑不起来，而是直接拿原生 NIO 写生产级高并发服务端，踩的坑实在太深了，Netty 实打实替你填平了四个大坑：

1. **绕开了臭名昭著的 JDK Epoll 空轮询 Bug**：在 Linux 环境下，早期某些内核与 JDK 组合中，哪怕没有任何 Socket 读写就绪，`Selector.select()` 也会瞬间返回 `0`，导致事件循环变成纯空转死循环，**直接把服务器 CPU 飙到 100%**。Netty 的解法极其漂亮：它给连续空轮询计数，一旦在阈值（默认 `512` 次）内持续触发无事件的立即返回，就自动触发 **`rebuildSelector()`**——新建一个干净的 `Selector`，把旧 Selector 上的所有 Channel 迁移过去再关掉旧的，彻底化解死循环。
2. **重构了反人类的原生 `ByteBuffer`**：JDK `ByteBuffer` 读写共用一个 `position` 指针，每次读写切换必须手动调 `flip()`、`clear()`、`compact()`，漏调一次直接读出脏数据；长度定死无法动态扩容；缺乏内存池复用。Netty 自研的 **`ByteBuf`** 把读指针 `readerIndex` 和写指针 `writerIndex` 彻底分离，支持动态扩容、引用计数和池化管理。
3. **开箱即用的网络基础设施**：TCP 半包/粘包拆解、连接空闲心跳检测、断线自动重连、高低水位写背压保护（`WriteBufferWaterMark`，防止对端消费慢导致本机发件队列把内存撑爆），Netty 全部抽象成了可插拔的 Handler。
4. **Linux 原生 Epoll 边缘触发优化**：Netty 提供基于 JNI 的 `EpollEventLoopGroup`，直接走 Linux 原生 Epoll 的 **ET（边缘触发）模式**，减少重复事件唤醒和 JVM 对象垃圾，还支持 `SO_REUSEPORT` 等底层参数，吞吐比 JDK 默认的 LT（水平触发）封装更高。

### 主从 Reactor 多线程模型与 EventLoop

> 💡 **面试官：画一画或讲清楚 Netty 的主从 Reactor 多线程模型是怎么协作的？为什么面试和规范里反复强调“绝对不能在 EventLoop 里做耗时业务”？**

![](10_中间件_images/Netty/Wk3fbX7Eoo38TXxGMHdc2EignYf.svg)

Netty 生产服务端最经典的就是**主从 Reactor 多线程模型**，把“接连接”和“干读写”彻底拆给两组线程池：
- **`BossGroup`（主 Reactor）**：只干一件事——轮询监听服务端端口上的 **`OP_ACCEPT` 新连接接入事件**（单端口场景只需 **1 个线程**就绰绰有余）。每完成一次三次握手接入新连接，把它封装成 `NioSocketChannel`，轮询注册到 `WorkerGroup` 里的某一个 `EventLoop` 上。
- **`WorkerGroup`（从 Reactor）**：默认线程数为 **`CPU 核心数 × 2`**。每个 `EventLoop` 线程都绑定着自己独立的一个 `Selector` 和任务队列，持续在事件循环里干三件事：**① 轮询名下成百上千条 Channel 的 `OP_READ` / `OP_WRITE` 网络 I/O 事件；② 执行普通异步任务队列（`taskQueue`）；③ 执行定时任务队列（`scheduledTaskQueue`，如心跳超时检测）。**

**Netty 性能极高的核心秘密——无锁串行设计**：
- **一条 `Channel` 在整个生命周期内，只固定绑定唯一一个 `EventLoop`（单线程）**；而一个 `EventLoop` 可以同时托管几千条 `Channel`。
- 这意味着同一条连接上的拆包、解码、入站处理、编码写回全部由同一个线程串行跑完，**彻底消除了同一连接内的锁竞争和线程上下文切换**！

**那为什么绝对不能在 `EventLoop` 里写耗时业务逻辑（查 MySQL、调远程 HTTP、复杂加解密）？**
正因为一个 `EventLoop` 线程同时照看着几千条活跃连接！一旦你在 `channelRead()` 里执行了一个耗时 300ms 的同步数据库查询，这个线程就被死死卡住，**挂在同一条 `EventLoop` 下的其余几千条连接连读写和心跳都全部停摆，整台服务的延迟瞬间雪崩**！

**生产正确做法**：`EventLoop` IO 线程只负责极快的二进制编解码、心跳和参数校验，一旦进入真正耗时的业务逻辑，必须立刻卸载给**独立的业务线程池**——要么在 `pipeline.addLast(businessEventExecutorGroup, new MyBizHandler())` 绑定独立业务线程组，要么在业务 Handler 内部异步提交给自定义的 `ThreadPoolExecutor`，完事后再通过 `ctx.writeAndFlush()` 交回原 `EventLoop` 写回网络。

### Netty 零拷贝的三个层面与 ByteBuf 内存管理

> 💡 **面试官：前面聊 Kafka 时说过 OS 的 `sendfile` 零拷贝，那 Netty 常说的“零拷贝”是一回事吗？具体体现在哪几个层面？**

面试官特别喜欢抓这个对比点：**操作系统层面的零拷贝聚焦在减少内核态与用户态的拷贝，而 Netty 的零拷贝把重心进一步延伸到了 JVM 用户态——尽量避免一切多余的字节数组内存复制！** 完整拆开有 **三个层面**：

1. **层面一：堆外直接内存（`DirectByteBuf`）直连 Socket I/O**
   - 如果用普通 JVM 堆内数组（`HeapByteBuf`）收发网络包，JDK 底层执行 Socket 写入前，必须先把字节数组从 JVM 堆临时拷贝一份到堆外直接内存（因为写入过程中如果发生 GC 搬动堆内对象地址，内核就会读到错乱内存）。
   - Netty 网络读写默认使用 **堆外直接内存（`DirectByteBuf`）**，Socket 数据直接读写堆外缓冲区，省掉“JVM 堆 ↔ 堆外内存”的冗余拷贝；再叠加借鉴 `jemalloc` 思想的 **内存池（`PooledByteBufAllocator`，按 Chunk / Page / Subpage 分级分配 + `FastThreadLocal` 线程本地缓存）**，大幅降低堆外内存频繁申请释放的开销与 GC 压力。
2. **层面二：逻辑组合与切片，物理内存一字节不拷**
   - **拼包用 `CompositeByteBuf`**：传统把协议 Header 和 Body 拼成一个完整包，必须新开一块大数组再调两次 `System.arraycopy`；`CompositeByteBuf` 直接把多个 `ByteBuf` **在逻辑上组合成一个连续视图，底层物理内存零复制**。
   - **切包用 `slice()` / `duplicate()` / `Unpooled.wrappedBuffer()`**：把一大块接收缓冲拆分成独立消息帧时，直接复用底层同一块内存区域，只维护各自独立的 `readerIndex` 和 `writerIndex` 指针，彻底省掉数组拷贝。
3. **层面三：大文件传输直通 OS `sendfile`（`DefaultFileRegion`）**
   - 当 Netty 需要向对端发送磁盘文件时，使用 `DefaultFileRegion`（底层封装了 JDK `FileChannel.transferTo()`，直调 Linux `sendfile()`），文件数据从 OS Page Cache 直接送往网卡，0 次用户态搬运。

> 🔎 **追问：Netty 大量用了堆外直接内存，如果业务代码忘了释放会怎么样？线上怎么排查直接内存泄漏？**

堆外直接内存不在 JVM 堆的常规垃圾回收管辖内，Netty 靠**引用计数（`ReferenceCounted`）**管理生命周期（新建计数为 1，`retain()` 加 1，`release()` 减 1，归零才归还内存池）。如果某处 Handler 读完 `ByteBuf` 既没继续往后传、又忘了调 `ReferenceCountUtil.release(msg)`（尤其在 `if` 提前 return 或异常分支里最容易漏！），直接内存就会像水龙头一样只进不出，最终抛出 **`OutOfMemoryError: Direct buffer memory`** 直接把进程打挂。

**排查手段**：Netty 内置了 **`ResourceLeakDetector`**（利用 Java 虚引用 `PhantomReference` 监控：如果一个 `ByteBuf` 对象本身已经被 GC 回收了，它的引用计数却仍然大于 0，说明肯定泄漏了！）。线上默认是轻量级 `SIMPLE` 采样，一旦日志报警 `LEAK: ByteBuf.release() was not called`，就在测试/预发环境开启 `-Dio.netty.leakDetection.level=PARANOID`（逐个追踪并记录分配堆栈），立刻定位到精确代码行；业务 Handler 建议直接继承 **`SimpleChannelInboundHandler<T>`**，它会在 `channelRead0` 结束后自动帮你 `release` 释放。

### Pipeline 责任链、粘包拆包与心跳检测

> 💡 **面试官：Netty 里怎么解决 TCP 粘包和拆包？顺便说说 `Pipeline` 的入站出站传播方向，以及长连接的心跳保活怎么设计。**

**1. Pipeline 双向责任链与易错点**
- 每个 `Channel` 内部对应一条 `ChannelPipeline`（由 `HeadContext ↔ Handler1 ↔ Handler2 ↔ ... ↔ TailContext` 构成的双向链表）。
- **入站事件（Inbound，读数据）**：从 `Head` 顺着往 `Tail` 传播（拆包解码器 → 协议解码 → 心跳检测 → 业务处理器）。
- **出站事件（Outbound，写数据）**：从 `Tail` 逆着往 `Head` 传播（业务写回 → 协议编码 → 写进 Socket）。
- **面试经典细节**：写回数据时，`channel.writeAndFlush()` 一定从 `Tail` 开始倒着走遍整条出站链；而 **`ctx.writeAndFlush()` 只从当前 Handler 往前找最近的 OutboundHandler**！这样性能更高，但如果编码器不小心注册在了当前业务 Handler 的后面，调 `ctx.writeAndFlush()` 就会直接跳过编码器导致发不出包。

**2. TCP 粘包/拆包根因与 `LengthFieldBasedFrameDecoder` 实战**
- 粘包/拆包根本不是 Netty 的 Bug，而是因为 **TCP 本质上是无消息边界的字节流协议**——内核的 Nagle 合并算法、TCP 发送缓冲区满、MSS 分片都会导致应用层一次读出半条消息或多条消息粘在一起。
- Netty 内置了四大解码器：定长（`FixedLengthFrameDecoder`）、行/分隔符（`LineBasedFrameDecoder` / `DelimiterBasedFrameDecoder`），以及**生产私有二进制协议（RPC/IM/物联网）几乎标配的长度域解码器 `LengthFieldBasedFrameDecoder`**。
- 比如设计一个“4 字节魔数 + 1 字节版本 + 1 字节序列化类型 + 4 字节 Body 长度 + N 字节 Body”的私有协议，只要配好这几个参数，拆包粘包一行代码搞定：

```java
// maxFrameLength=1MB, lengthFieldOffset=6(跳过魔数4+版本1+序列化1),
// lengthFieldLength=4(长度字段占4字节), lengthAdjustment=0, initialBytesToStrip=0(保留完整包头供后续校验)
pipeline.addLast(new LengthFieldBasedFrameDecoder(1024 * 1024, 6, 4, 0, 0));
```

**3. 长连接心跳检测（`IdleStateHandler`）**
- 很多人会问：“TCP 协议自己不是有 `SO_KEEPALIVE` 吗，干嘛还要在 Netty 里手写应用层心跳？”
  - 第一，TCP Keepalive 默认闲置 **2 小时**才发第一次探测包，等发现死连接服务器句柄早被耗干了；
  - 第二，TCP Keepalive 跑在操作系统内核态，就算应用层业务进程早就死锁或 Full GC 假死了，内核照样能回 ACK，完全检测不出业务不可用！
- **Netty 生产标准做法**：在 Pipeline 前部加入 `new IdleStateHandler(readerIdleSeconds, writerIdleSeconds, allIdleSeconds, TimeUnit.SECONDS)`：
  - **服务端**：重点监控**读空闲**（如 30 秒没收到客户端任何数据或心跳），在自定义 Handler 的 `userEventTriggered()` 里捕获 `IdleState.READER_IDLE`，连续 2～3 次读空闲果断 `ctx.close()` 断开僵尸连接、释放内存与文件描述符。
  - **客户端**：重点监控**写空闲**（如 10 秒没发业务包），触发 `WRITER_IDLE` 时自动向服务端发送一个极轻量的 PING 心跳帧保活；同时监听 `channelInactive` 触发带指数退避的断线重连。

---

## 06 Elasticsearch

Elasticsearch 是搜索与日志分析架构的核心组件。面试官问 ES，早就过了“什么是索引和文档”的阶段，真正拉分的是三道硬菜：**倒排索引 + FST 为什么比 B+ 树快、近实时（NRT）写入的 Refresh/Translog/Flush/Merge 全链路、深分页为什么把节点打 OOM 以及 MySQL 到 ES 的同步一致性**。

### 倒排索引与分词器：为什么搜得比 MySQL 快

> 💡 **面试官：MySQL 也有 B+ 树索引，为什么商品搜索、日志排查不能直接用 MySQL，必须上 Elasticsearch？倒排索引底层到底靠什么结构这么快？**

先直击 MySQL 的结构边界：InnoDB 的 B+ 树是按字段完整值的字典序排序的，做主键等值查询和最左前缀范围查询极快，但一碰到商品标题里的前导模糊检索 `LIKE '%无线降噪耳机%'`，B+ 树直接失效退化成全表扫描；多维度动态条件自由组合过滤时，也很难靠提前建死的联合索引全覆盖，更缺少中文分词、同义词扩展和 BM25 相关性打分能力。

**Elasticsearch（底层 Lucene）查得快，不是因为“全放内存里”，而是靠精妙的三层倒排索引结构**：

1. **Posting List（倒排列表）**：反转了“文档 → 词”的正向关系，按“词项（Term） → 出现的文档 ID 集合（外加词频 TF 与位置 Offset 供相关性打分和短语匹配）”组织。为了节省空间并加速多条件交并集，Lucene 用 **Frame of Reference（FOR 增量差值编码）**和 **Roaring Bitmap（压缩位图）** 压缩文档 ID 列表——查“品牌=华为 AND 价格区间 AND 关键词=手机”时，底层直接拿几个 Bitmap 做高速按位与运算，纳秒级出结果！
2. **Term Dictionary（词典）**：把所有分词后的 Term 排好序存磁盘，虽然可以二分查找，但海量词典直接二分磁盘仍会产生多次随机 I/O。
3. **Term Index（词项索引，FST 前缀树）**：**这是 Lucene 最惊艳的黑科技！** 它不会把完整的词典塞进内存，而是用 **FST（Finite State Transducer，有限状态转换器）** 把词典的公共前缀和后缀极致压缩成一棵极小的状态机树**常驻内存**（体积极小，往往只有原词典的几十分之一）。搜索关键词时，先在内存里的 FST 瞬间定位到磁盘 `Term Dictionary` 的某个极小 Block 起始位置，**只需 1 次磁盘顺序读**就能精准拿到 Posting List！

**分词器（Analyzer）与 Mapping 踩坑**：
- 分词器走三步流水线：`Character Filter`（去 HTML 标签、字符替换）→ `Tokenizer`（真正切词，中文生产标配 IK 分词器：**建索引时用 `ik_max_word` 细粒度拆分拉高召回率，查询时用 `ik_smart` 粗粒度拆分保精准度**）→ `Token Filter`（转小写、滤停用词、扩展同义词）。
- **Mapping 高频坑**：`text` 类型会被分词用于全文检索，但**不能直接拿来精确过滤、排序或聚合**；`keyword` 类型不分词原样建倒排和 `Doc Values` 列存，专供精确等值（`term`）、排序和 `aggs` 聚合。如果拿 `text` 字段硬做排序聚合会逼迫 ES 开 `fielddata` 把海量词条全加载进 JVM 堆直接 OOM！生产上对商品名称、标签类字段通常配成 `text` 主字段 + `.keyword` 子字段双用。

### 近实时（NRT）写入全链路、段合并与集群查询

> 💡 **面试官：为什么一直说 Elasticsearch 是“近实时（NRT）”而不是强实时？一条文档写进去，从内存 Buffer、Refresh、Translog、Flush 到后台 Merge，每一步到底在干嘛？**

先说集群路由层：写请求发到任意节点（它临时充当 Coordinating 协调节点），按 **`shard = hash(routing) % number_of_primary_shards`**（默认 `routing` 就是文档 `_id`，**这也是主分片数建索引时必须规划好、后续不能直接修改的根本原因**）精准路由到目标主分片（Primary Shard）；主分片本地写成功后并行转发给所有活跃副本分片（Replica Shard），满足 `wait_for_active_shards` 即可响应客户端。

再看单分片内部，一条文档从写进去到“能搜到、绝不丢、占盘少”的完整四步生命周期：

```mermaid
flowchart LR
    Doc["写入文档"] --> Buf["1. JVM Memory Buffer (此时不可搜)"]
    Doc --> TL["同步追加 Translog 磁盘日志 (防断电丢数)"]
    Buf -->|"2. 默认每 1s refresh"| Seg["生成不可变 Segment 进 OS Page Cache (立刻可搜! NRT)"]
    Seg -->|"3. 每 30m 或 Translog 达 512MB flush"| Disk["fsync 强制刷物理盘 + 写 Commit Point + 清空旧 Translog"]
    Disk -->|"4. 后台异步 Merge"| BigSeg["小段合并成大段 + 物理清除 .del 墓碑数据"]
```

1. **双写 Memory Buffer 与 `translog`**：文档先放进 JVM 内存索引缓冲（此时还没构建可检索的段，**搜不到**）；同时把操作顺序追加到磁盘的 **`translog`（事务日志）** 中（默认每次请求都 `fsync` 落盘，就算机器瞬间掉电重启，也能靠回放 `translog` 找回还没刷盘的数据）。
2. **每秒 `refresh`（“近实时”的真相）**：默认每隔 **1 秒**（`index.refresh_interval = 1s`），ES 把内存 Buffer 里攒的数据生成一个全新的不可变 Lucene **Segment（索引段）**，先写入操作系统的 **Page Cache（文件系统缓存）**，再清空 Buffer。**只要段进入 OS Page Cache 就能立刻被搜索到了**，不需要等待极慢的物理磁盘 `fsync`！正因为存在这默认 1 秒的延迟窗口，ES 才被称为**近实时（Near Real-Time）**。
   - **写入调优干货**：日志采集、离线全量建索引这类不要求 1 秒搜到的重写入场景，把 `refresh_interval` 调大到 `30s`（全量灌数时甚至临时设 `-1` 灌完再改回），能避免频繁产生海量细碎小段，写入吞吐直接翻几倍！
3. **定期 `flush`（真正物理持久化）**：默认每 **30 分钟**或 `translog` 体积涨到 **512MB** 时触发一次 `flush`：先把 Buffer 刷出新段，再调 `fsync` 把 OS Page Cache 里所有未落盘的段强制写进物理磁盘，记录新的 `Commit Point` 提交点，最后截断清空旧的 `translog`。
4. **后台 Segment Merge（段合并）与更新/删除的代价**：
   - 每秒一个新段很快会攒出几千个小段，既耗尽文件句柄又拖慢查询遍历。后台 Merge 线程会挑尺寸相近的小段合并成大段并删除旧小段。
   - **更新与删除的本质**：因为 Lucene 的段一旦生成就**绝对不可变（Immutable）**，删除一条文档其实只是在对应的 `.del` 文件里打个墓碑标记（查询结果返回前顺手过滤掉）；更新一条文档本质是**“标记老文档删除 + 重新写一条全新文档”**！直到后台执行 **Segment Merge** 时，被标记删除的老版本才会被真正物理剔除并释放磁盘空间。所以频繁原地高频 Update 的业务不适合直接把 ES 当主库用。

> 🔎 **追问：ES 搜索一条请求时，为什么不一步到位返回文档，而要拆成 Query Phase 和 Fetch Phase 两阶段？**

为了极致减少网络传输和内存消耗：
- **Query Phase（查询算分阶段）**：协调节点把请求广播到索引的所有相关分片（主分片和副本分片按自适应轮询分担读压力）。每个分片只在本地倒排索引里搜出本地排名前 `from + size` 的极轻量清单——**只返回 `(docId, score)` 二元组，不传完整文档 JSON**。
- **Fetch Phase（回表取数阶段）**：协调节点把所有分片报上来的候选列表做一次全局归并排序，挑出真正最终要展示的 `size` 条 `docId`，再去对应的分片按 `docId` 批量拉回完整的 `_source` 文档组装返回。

### 深分页陷阱与 MySQL 到 ES 数据同步方案

> 💡 **面试官：线上有同学写了个 `from=100000, size=20` 翻第 5000 页，结果直接把 ES 节点打崩 OOM 了！深分页为什么这么致命，生产该怎么改？**

把账算清楚就一目了然了：假设一个索引有 10 个分片，你要查全局第 100001～100020 条数据（`from=100000, size=20`）。

由于各个分片的数据相互独立，协调节点在没拿到数据前根本不知道全局第 10 万条到底落在哪个分片里！于是 **10 个分片被迫各自在本地查出并排序前 `100020` 条 `(docId, score)`**，然后一股脑全部通过网络发给协调节点；**协调节点不得不在堆内存里对 `10 × 100020 ≈ 100 万` 条数据做全局大顶堆归并排序**，最后把前面 100 万条全扔掉，只留下末尾 20 条！页码越深，CPU 和内存呈乘数级爆炸。

ES 官方为了保命，默认锁死了 **`index.max_result_window = 10000`**，超过直接报错拒绝——**千万不要为了偷懒去把这参数改成 100 万，改完高并发下分分钟把集群打 OOM！**

**三种生产级深分页解法对比**：
1. **业务层硬限制（C 端搜索首选）**：就像主流电商和搜索引擎一样，产品上直接限制最多翻到第 100 页（引导用户加筛选项缩小范围），几乎没有真实用户会一页页翻到第 5000 页。
2. **`search_after + PIT（Point In Time）`（官方唯一推荐的实时深分页）**：
   - 不支持随机跳页，改为“下一页带着上一页最后一条记录的排序值数组（必须末尾拼一个唯一平局字段如 `_id` 防排序值相同漏数据）”作为游标发给各分片。每个分片直接跳过游标之前的数据，只取后面 `size=20` 条！**无论翻到第 10 万页还是第 1000 万页，协调节点每次只需要归并 `Shard数 × 20` 条数据，内存和耗时恒定 O(1)！**
   - 配合 ES 7.10+ 引入的 **PIT（轻量时间点快照视图）**，还能解决翻页途中因为新文档写入或段合并导致页面数据错位重复或漏掉的问题。
3. **`Scroll` 游标（仅限离线导数，严禁给线上 C 端用）**：Scroll 会在服务端长时间锁住历史快照里的旧段不让删除合并，极其耗费堆内存和磁盘空间，**只适合后台离线全量导出数据或重建索引（Reindex）**。

> 🔎 **追问：核心数据在 MySQL 里，怎么同步到 ES 保证检索准确？双写、发 MQ、Canal 听 Binlog 怎么选？**

| 同步方案 | 实现原理 | 核心优点 | 致命短板 / 适用场景 |
| :--- | :--- | :--- | :--- |
| **业务代码同步双写** | 写完 MySQL 紧接着调 ES Client 写索引 | 简单直观，几乎无延迟 | 强耦合、ES 抖动直接拖垮主链路、半截失败极难补一致；**仅适合玩具/小工具** |
| **业务发 MQ 异步同步** | 写库后发 MQ（配事务消息/本地消息表），消费端写 ES | 解耦、削峰抗压 | 侵入业务代码（写入口多极易漏发），并发更新同一行需防乱序覆盖 |
| **Canal / Debezium 监听 Binlog + MQ（生产主流）** | 伪装 MySQL Slave 实时订阅 Binlog 变更 → 发 Kafka/RocketMQ → 消费端 `_bulk` 批量写 ES | **对业务代码 0 侵入**，天然按 Binlog 提交顺序严格有序，批量写吞吐极高 | 架构多了一层同步组件需要运维监控，适合中大型搜索与宽表聚合系统 |

**生产落地两个细节加分点**：
- **防乱序覆盖 & 宽表聚合**：如果 ES 索引是一张聚合了订单、商品、商家多张表的宽表，消费 Binlog 事件时不要直接拿单条 Binlog 字段覆盖，而是以主实体 ID 触发一次反查最新快照（或配合 MySQL 递增 `update_version` 字段使用 ES 的 `external` 版本乐观锁，拒绝旧版本覆盖新版本），再走 ES **`_bulk` 批量写入**（每批控制 5MB～15MB 吞吐最佳）。
- **最终一致兜底**：任何实时同步链路都可能因极端故障丢数，建议每天凌晨低峰跑一次按 `update_time` 增量比对或抽样对账的 XXL-Job 任务，查漏补缺。

---

## 07 Dubbo

Dubbo 是国内 Java 微服务生态里极具代表性的高性能 RPC 框架。面试官问 Dubbo，很少只听你背概念，而是重点挖四个点：**完整调用链路（含注册中心挂了还能不能调）、Dubbo SPI 凭什么比 JDK SPI 强、容错策略的非幂等重试大坑、负载均衡的预热与慢节点躲避**。

### 服务注册发现与 RPC 调用全链路

> 💡 **面试官：微服务间互调已经有 HTTP/OpenFeign 了，为什么很多大厂内部高频调用还是首选 Dubbo？一次 Dubbo 调用从头到尾走过哪些核心环节？**

相比传统基于 HTTP/1.1 + JSON 文本的 REST 调用，Dubbo 默认依托 **Netty 多路复用 TCP 长连接** + 高效二进制序列化（Hessian2 / Protobuf / Kryo），编解码体积和 CPU 开销显著更低；而且 Dubbo 3 推出了基于 HTTP/2 + Protobuf 的 **Triple 协议**，在保住高性能流式通信的同时，打通了跨语言与云原生网关穿透能力。更重要的是，它把服务治理做到了极细的颗粒度。

**一次 Dubbo 远程调用的完整 7 步链路**：
1. **服务暴露与注册（含 Dubbo 3 应用级发现升级）**：Provider 启动时绑定 Netty 端口并向注册中心（早期常用 ZooKeeper 临时节点，如今主流 Nacos）注册服务地址。**Dubbo 3 有一项关键演进**：以前 Dubbo 2 是**接口级服务发现**（1 个应用暴露 50 个接口 × 1000 台机器 = 5 万条 URL 塞爆注册中心内存和推送带宽）；Dubbo 3 改为**应用级服务发现**（注册中心只管应用实例地址，接口元数据走轻量映射查询），把注册中心内存和推送流量直接砍掉 90%。
2. **订阅与本地缓存容灾**：Consumer 启动时从注册中心订阅地址列表，并**同时缓存在本地内存和磁盘文件里**。这就带来一个经典面试结论：**哪怕注册中心突然全挂了，已经启动的 Consumer 和 Provider 之间依然能靠本地缓存继续正常发起 RPC 调用！**（只是故障期间无法感知新节点上下线）。
3. **动态代理透明拦截**：业务代码调用注入的远程接口，实际执行的是框架动态生成的字节码代理类（默认 **Javassist** 生成代理代码，避免纯反射损耗），将接口名、方法、参数封装成 `Invocation`。
4. **集群容错层（Cluster → Directory → Router → LoadBalance）**：先由 `Directory` 拿到当前可用 Invoker 列表 → 经 `Router`（同机房优先、标签灰度路由、黑白名单）过滤 → 再由 `LoadBalance` 选定一台目标节点。
5. **Filter 链与 Netty 异步发送**：走过监控、TraceID 透传、限流等 `Filter` 后序列化成协议包，生成全局唯一 `requestId` 并创建 `DefaultFuture` 存进全局 Map，通过 Netty 异步发包，调用线程在 `DefaultFuture.get(timeout)` 上挂起等待（或异步回调）。
6. **Provider 派发业务线程池执行**：Provider 的 Netty IO 线程完成拆包解码后，绝不直接在 IO 线程跑业务，而是按派发策略（`Dispatcher` 默认 `all`）把请求扔给**独立业务线程池**执行真实方法，完事把返回值连同原 `requestId` 写回通道。
7. **响应匹配与线程唤醒**：Consumer 的 Netty IO 线程收到响应包，按 `requestId` 从 Map 里捞出对应的 `DefaultFuture`，写入结果并唤醒挂起的业务线程，整个调用像本地方法一样丝滑返回。

### Dubbo SPI 扩展机制（深度对比 JDK SPI）

> 💡 **面试官：Dubbo 架构最出名的是它的微内核 + 插件化设计，协议、序列化、负载均衡全能热替换。它的 SPI 机制和 JDK 自带的 SPI 到底有什么区别？**

先说 **JDK 原生 SPI（`ServiceLoader`）的三个硬伤**：
1. **全量一股脑实例化**：读到 `META-INF/services/` 下的所有实现类时，不管你用不用得上，统统实例化一遍，白白浪费内存和启动耗时（如果某个根本用不到的扩展缺第三方依赖包，还会直接抛 `ClassNotFoundException` 崩掉）。
2. **不能按名字精准拿实现**：只能用迭代器逐个遍历自己写 `if` 挑，极不灵活。
3. **没有依赖注入和 AOP 能力**：扩展类依赖其他组件时没法自动装配。

**Dubbo SPI（`ExtensionLoader`）针对性做了四项脱胎换骨的升级**：
1. **Key-Value 按需懒加载**：配置文件采用 `key=实现类全限定名`（如 `leastactive=org.apache.dubbo...LeastActiveLoadBalance`）。只有真正调用 `getExtension("leastactive")` 时才加载并实例化这一个类，再缓存复用，极省资源。
2. **Adaptive 自适应扩展（`@Adaptive` 动态路由）**：这是 Dubbo 最核心的黑魔法！同一套代码里，不同接口可能配置了不同协议或负载均衡，你不可能在启动时把实现写死。Dubbo 会在运行时**动态拼接 Java 源码并用 Javassist 编译生成一个自适应代理类**，每次调用时实时从上下文 `URL` 参数（如 `?loadbalance=consistenthash`）里读取名字，再动态路由给对应 SPI 实现！
3. **自动 IoC 依赖注入**：实例化扩展类时，Dubbo 会扫描其 `setter` 方法，自动把依赖的其他 SPI 扩展点（甚至 Spring 容器里的 Bean）注入进去。
4. **自动 AOP 装饰器包装（Wrapper）**：如果某个实现类的构造器接收同一接口作为参数，Dubbo 自动把它识别为 Wrapper 包装类，加载真实实现时自动层层套壳——日志记录、调用计数、监控指标收集全靠这套无侵入 AOP 自动织入。

### 集群容错与负载均衡策略

> 💡 **面试官：Dubbo 提供了哪些集群容错和负载均衡策略？在线上配置超时和重试时，最容易踩的事故坑是什么？**

**一、集群容错（Cluster）——必须区分接口是否幂等！**
- **`Failover`（失败自动切换节点重试，默认策略，默认 `retries=2` 即最多调 3 次）**：
  - **适用范围：仅适合幂等读操作！**
  - **线上血泪头号大坑**：很多团队给新增订单、扣款、扣库存、发短信这类**非幂等写接口**忘了覆盖默认策略，结果下游只是短暂 GC 卡顿超时了一点点（其实已经写库成功了），上游立刻触发重试再调另一台机器，**直接造成重复扣款、超发优惠券**；更可怕的是，在下游雪崩变慢时，默认重试会把流量瞬间放大 3 倍，彻底压死整个集群！
- **`Failfast`（快速失败，只发起一次调用，失败立刻抛异常）**：**所有非幂等写接口的必选策略**（同时配 `retries=0`）。
- **`Failsafe`（失败安全，直接吞异常记日志）**：适合写审计日志、非核心埋点上报等绝不能连累主流程的旁路接口。
- **`Failback`（失败后台记录队列，定时异步重发）**：适合消息推送、状态同步类允许最终成功的通知接口。
- **`Forking`（并发同时调多台，谁先回来用谁的结果）**：拿机器算力换极致低延迟，只适合对 RT 极度苛刻的只读查询。
- **`Broadcast`（广播调用所有提供者，任意一台报错即失败）**：适合通知所有下游节点刷新本地缓存或重载配置。

**二、负载均衡策略（LoadBalance）——看清算法细节与适用场景**
- **加权随机（`Random`，默认）**：按权重分布随机选取，调用量越大分布越均匀。**关键加分细节——启动预热（Warmup）**：一台刚启动的 Java 机器，JVM JIT 还没完成热点编译、本地缓存也是冷的，如果立刻给它满权重流量很容易直接被打死；Dubbo 会检查 Provider 启动时长（默认预热 10 分钟），启动初期按比例动态压低其实际权重，让流量随预热平滑爬坡！
- **平滑加权轮询（`RoundRobin`）**：借鉴了 Nginx 的平滑加权轮询算法（动态维护 `currentWeight`），避免权重高的节点连续扎堆吃掉一整波请求，而是与低权重节点均匀穿插。
- **最小活跃数（`LeastActive`）**：每台机器维护一个“当前正在处理尚未返回的并发请求数”，优先选活跃数最少的机器。**妙处在于：响应越慢的机器，请求越容易在它那儿堆积、活跃数越高，因此天然实现“慢节点自动降流”！**（活跃数并列时再按权重随机）。
- **最短响应时间（`ShortestResponse`）**：滑动统计窗口内优先挑平均 RT 最短的节点，进一步精准避开抖动慢节点。
- **一致性哈希（`ConsistentHash`）**：对指定参数（默认第一个参数，可配如 `userId`）计算哈希并引入虚拟节点（默认 160 个，防止节点少时负载严重倾斜），让同一业务键的请求稳定打到同一台机器，极大提升服务端本地缓存（如 Caffeine）命中率。

> 🔎 **追问：超时时间 `timeout` 和重试次数在 Provider 和 Consumer 都能配，冲突了听谁的？团队规范应该配在哪边？**

- **配置优先级记住一条黄金法则**：**粒度越细越优先（方法级 > 接口级 > 全局级）；相同粒度下，Consumer 端 > Provider 端**。
- **生产最佳实践**：
  1. **由 Provider 端在接口/方法级给出合理默认 `timeout`**——因为只有服务提供者最清楚自己方法里查了几次库、大概几十毫秒能返回；同时写接口在 Provider 端就显式声明 `retries=0`。
  2. **Consumer 端只在自身 SLA 更严格时覆写更短的超时**，且上游总超时一定要大于下游超时，防止上游早早超时断开、下游还在白白算结果浪费资源。

---

## 08 消息队列选型

到了架构选型题，面试官最怕听到背产品说明书——他真正想看的是：**面对真实业务需求，你能不能迅速抓出核心约束，一锤定音给出有理有据的选型拍板，并且清楚引入 MQ 的代价。**

### 核心维度全景对比表

| 核心对比维度 | Kafka | RocketMQ | RabbitMQ |
| :--- | :--- | :--- | :--- |
| **核心定位** | 高吞吐分布式流式数据平台 / 日志管道 | 金融与电商级高可靠在线业务消息平台 | 成熟 AMQP 路由队列 / 轻量级业务消息总线 |
| **底层存储与零拷贝** | 单分区独立 `.log` 文件 + **`sendfile`** 零拷贝（数据不回用户态） | 单机全局唯一 **`CommitLog`** 混合顺序写 + 定长 20B `ConsumeQueue` + **`mmap`** | Erlang 进程队列 + 磁盘持久存储（Quorum Queue 走 Raft 日志） |
| **单机吞吐上限** | **百万级 TPS**（吞吐天花板） | **十万级 TPS**（兼顾高吞吐与业务特性） | **万级 TPS**（吞吐偏低，但单条延迟可达微秒级） |
| **Topic / 分区规模** | 单机超过几百～几千分区易退化为随机写，吞吐骤降 | 单机支撑**上万 Topic/队列**依然保持 100% 顺序写 | 队列过多时元数据与调度开销上升，适合中小规模 |
| **路由与过滤能力** | 仅支持按 Topic 订阅，无服务端消息内容过滤 | 支持 **Tag 过滤**（高效 8B HashCode 预筛）与 SQL92 属性过滤 | **路由最强**：Direct / Topic 通配符 / Fanout / Headers 灵活编排 |
| **延迟消息** | 无原生支持（需自行基于时间轮或外挂组件实现） | 原生支持（4.x 固定 18 档；**5.x 任意秒级持久化时间轮**） | TTL + 死信队列（注意单条 TTL 队头阻塞）或官方延迟插件 |
| **事务消息** | 仅支持 `Kafka → Kafka` 流处理 EOS，不感知外部 DB | **原生 2PC 半消息 + Broker 定时回查**，开箱即用 | 无原生回查（不推荐性能极差的 AMQP 事务，靠 Outbox 本地消息表） |
| **死信与重试体系** | 无原生消费重试与死信队列，需业务/框架（如 Spring Kafka）自行搭建 | 原生消费组级 **`%RETRY%` 阶梯退避重试** + **`%DLQ%` 死信队列** | 原生支持死信交换机（DLX），重试需结合本地或插件编排 |
| **高可用与选主** | 分区多副本 + ISR + KRaft（原 ZooKeeper） | 主从同步复制 + DLedger（Raft）/ 5.x Controller 自动切主 | 推荐 **Quorum Queue（Raft 强一致仲裁队列）**替代老旧镜像队列 |
| **生态与运维门槛** | 大数据生态霸主（Flink / Spark / ClickHouse 无缝对接） | Java 语言开发，源码友好，国内大厂与云原生支持极好 | 跨语言 AMQP 协议支持最广，自带 Web 控制台上手极快；但 Erlang 源码二开门槛高 |

### 面试官追问“你们项目怎么选 MQ”的拍板思路

> 💡 **面试官：如果让你从零搭建一套后端架构，Kafka、RocketMQ、RabbitMQ 到底怎么选？别绕弯子，直接给我拍板结论。**

面试时最忌讳模棱两可地说“各有优缺点都行”，直接按**业务主诉求**干脆拍板，面试官最吃这一套：

1. **海量日志采集、用户行为埋点、监控指标流、MySQL Binlog CDC 同步、对接 Flink/Spark 实时数仓 → 闭眼选 Kafka。**
   - 拍板理由：这类场景数据量动辄每天几十亿上百亿，吞吐量、压缩比和大数据生态无缝对接压倒一切，不需要事务消息或复杂路由，允许极少数非关键日志按吞吐优先取舍。
2. **电商交易、金融支付、订单状态机流转、库存扣减、秒杀削峰等核心在线业务链路 → 首选 RocketMQ。**
   - 拍板理由：核心在线交易绕不开**顺序状态流转、下单与发消息事务最终一致、30 分钟超时关单、消费失败阶梯重试与死信兜底、大量微服务独立 Topic**——这些 RocketMQ 全都是原生开箱即用的；而且纯 Java 栈，排查线上故障和二次扩展对 Java 团队最友好。
3. **中后台管理系统、内部审批通知、多条件复杂规则分发、中小规模且追求低延迟与快速落地 → 选 RabbitMQ。**
   - 拍板理由：如果吞吐量就在每秒几千以内，但分发规则很复杂（比如按部门、事件类型、优先级灵活路由到多个队列），RabbitMQ 的 Exchange 路由模型写起来最优雅，搭配 Quorum Queue 足够稳定省心，自带管控台零成本上手。
4. **成熟大厂的真实常态：混合架构，各干各的活。**
   - 不要陷入“全公司只能选一种 MQ”的思维误区——真实中大型架构通常是**核心在线交易跑 RocketMQ（或 RabbitMQ），全链路日志、埋点和数仓流管道跑 Kafka**，让最擅长干活的工具去扛对应负载。

> 🔎 **追问：那什么时候压根不应该引入消息队列？引入 MQ 会给系统带来什么额外负担？**

懂“什么时候不用”往往比懂“怎么用”更能体现架构成熟度：
- **引入 MQ 必须付出的三笔隐性成本**：
  1. **系统可用性多了一层硬依赖**：MQ 集群一旦抖动或挂掉，依赖它的发消息链路就会受波及，必须配集群高可用与降级开关。
  2. **一致性模型变复杂**：原本一个同步方法里清清楚楚的调用结果，变成异步最终一致后，必须补齐**防丢失、防重复幂等、防乱序、积压报警与死信补偿**一整套工程治理。
  3. **全链路排障变难**：必须把分布式 `TraceId` 透传进消息 Header，否则异步断链后查问题像大海捞针。
- **坚决别硬上 MQ 的场景**：
  - 上游必须同步等待下游强一致处理结果才能继续（老老实实走 RPC / 同步接口）；
  - 每天只有几百上千次请求的低频内部后台任务，直接用本地数据库状态表 + 定时任务或者进程内异步线程池就稳稳搞定，没必要为了“架构看起来高大上”平白背上一套分布式集群的运维包袱。

### 生产落地终极核查清单（端到端不丢不重不乱）

面试结尾如果被问到“把消息端到端不丢、不重复执行浓缩成一套上生产前必查的配置核对单”，直接报出下面三段关键参数与避坑红线，收尾极稳：

```properties
# 1. Producer 生产端：禁止 fire-and-forget，必须带失败回调兜底 + 全 ISR 确认 + 单分区幂等保序
acks=all
retries=2147483647
delivery.timeout.ms=120000
enable.idempotence=true
max.in.flight.requests.per.connection=5

# 2. Broker 存储端：至少 3 副本跨机部署、最少 2 个同步副本在 ISR 中防 acks=all 退化、严禁脏选主
replication.factor=3
min.insync.replicas=2
unclean.leader.election.enable=false

# 3. Consumer 消费端：关闭自动提交，坚持“业务写库与幂等去重表同一本地事务提交成功 -> 再手动提交位点”
enable.auto.commit=false
# 控制单批拉取规模，防止业务耗时超 max.poll.interval.ms 引发 Rebalance 风暴
max.poll.records=50
# 升级增量协作式重平衡，告别全局 STW
partition.assignment.strategy=org.apache.kafka.clients.consumer.CooperativeStickyAssignor
# 红线提醒：若拉取后丢进内存异步线程池提速，绝不能在 poll 线程直接 commitSync！
# 必须按分区维护“连续已完成的最大安全位点前缀（Contiguous Safe Offset Prefix）”再提交，防断电漏消费慢任务。
```
