# JUC

> **面试导读**：这篇讲义和高频榜分工明确——高频榜帮你 2 分钟把主干答稳，这里专门把**CPU 缓存与内存屏障、源码级数据结构推导、线上死锁与内存泄漏排查、以及面试官连续 3～4 轮深挖**彻底讲透。JUC 面试的绝对火力集中在 **03 ThreadLocal**、**04 线程池**、**05 AQS 原理**、**06 CAS 与原子类**、**07 synchronized 与 Lock** 和 **09 线程安全与 JMM**；同时配上 **08 并发经典题** 的可手写 Java 模板，确保从底层原理到代码手撕都能接得住。

## 本篇包含

01. 线程基础
02. volatile关键字
03. ThreadLocal
04. 线程池
05. AQS原理
06. CAS与原子类
07. synchronized与Lock
08. 并发经典题
09. 线程安全与JMM

## 01 线程基础

线程基础通常是 JUC 面试的开场热身题。面试官表面上问状态、`wait`/`sleep` 和线程停止，实际上是在探你对 JVM 线程模型、Monitor 锁归属以及协作式中断的底层理解够不够扎实。

### 线程的创建方式与底层本质

> 💡 **面试官：Java 创建线程有哪些方式？底层其实有区别吗？**

常见写法一般答四种：**继承 `Thread` 类**、**实现 `Runnable` 接口**、**实现 `Callable` 接口配合 `FutureTask`**、以及**通过线程池（`ThreadPoolExecutor`）复用线程**。如果面试官聊到高版本 JDK，还可以顺带补一句 **JDK 21 虚拟线程（`Thread.ofVirtual()`）**，它由 JVM 调度在少量载体平台线程上，大幅降低了高并发 IO 的内存和切换成本。

如果往底层深挖一层，**真正向操作系统申请创建平台线程的入口其实只有一个，就是 `Thread.start()`**（底层调用 native 方法 `start0()`，在 Linux 下对应 `pthread_create` 映射到 1:1 内核线程）：

- `继承 Thread` 把“线程调度”和“业务逻辑”耦在一起，受 Java 单继承限制，灵活性差。
- `Runnable` 只是把**任务逻辑**从线程里解耦出来，交给 `Thread` 执行。
- `Callable + FutureTask` 补齐了“带返回值、能抛受检异常”的能力：`FutureTask` 同时实现了 `Runnable` 和 `Future`，它在自己的 `run()` 方法里包了一套状态机（`NEW -> COMPLETING -> NORMAL / EXCEPTIONAL`）和阻塞等待链表，主线程调 `get()` 时如果任务没完，就会用 `LockSupport.park()` 挂起，等算完再唤醒取走 `outcome`。
- **生产环境统一优先使用线程池**：手动频繁 `new Thread` 不仅反复进出内核态开销极大，每个平台线程默认还要吃掉约 1MB 栈空间，并发上来很容易直接 OOM 或拖死 CPU；线程池通过复用常驻 `Worker` 线程，实现了资源可控和队列削峰。

> 🔎 **追问：`Callable` 任务内部抛了异常，为什么控制台有时看不到报错？**

因为 `FutureTask.run()` 内部用 `try-catch (Throwable ex)` 把所有异常都兜住了，然后调用 `setException(ex)` 把异常对象存进了内部的 `outcome` 字段，**并不会向外抛给线程的 `UncaughtExceptionHandler`**。只有外部调用方显式执行 `future.get()` 时，它才会拆包抛出 `ExecutionException`。所以只要你用了 `submit()` 却不看返回值，异常就会被静默吞掉。

### 线程的六种状态与精准区分

> 💡 **面试官：Java 线程有哪几种状态？`BLOCKED` 和 `WAITING` 在底层到底有什么区别？**

`Thread.State` 枚举严格定义了 **6 种状态**：`NEW`（新建未启动）、`RUNNABLE`（可运行）、`BLOCKED`（锁阻塞）、`WAITING`（无限期等待）、`TIMED_WAITING`（限时等待）、`TERMINATED`（已终止）。

```mermaid
stateDiagram-v2
    [*] --> NEW: new Thread()
    NEW --> RUNNABLE: start()
    RUNNABLE --> BLOCKED: 竞争 synchronized 锁失败
    BLOCKED --> RUNNABLE: 成功抢到 synchronized 锁
    RUNNABLE --> WAITING: wait() / join() / LockSupport.park()
    WAITING --> RUNNABLE: notify() / notifyAll() / unpark()
    RUNNABLE --> TIMED_WAITING: sleep(ms) / wait(ms) / join(ms) / parkNanos()
    TIMED_WAITING --> RUNNABLE: 超时或提前被唤醒
    RUNNABLE --> TERMINATED: run() 执行结束或未捕获异常退出
    TERMINATED --> [*]
```

面试里最容易被追问的细节有两个，答准了立刻拉开差距：

1. **`RUNNABLE` 不等于“此刻正占着 CPU 跑”**：Java 把操作系统层面的 **Ready（就绪等时间片）** 和 **Running（正在核上执行）** 合并成了 `RUNNABLE`。甚至当线程阻塞在传统 BIO（例如 `SocketInputStream.socketRead0()` 等下游网络回包）时，操作系统已经把线程挂起了，但在 JVM 视角它依然显示为 `RUNNABLE`。所以线上用 `jstack` 查接口超时，看到一堆线程停在 `RUNNABLE` 的网络读取栈帧，本质是在等 IO，不是在空转烧 CPU。
2. **`BLOCKED` 和 `WAITING` / `TIMED_WAITING` 的严格分水岭**：

| 维度 | `BLOCKED` | `WAITING` / `TIMED_WAITING` |
| - | - | - |
| 触发性质 | **被动卡住**：抢锁失败进门不得 | **主动让出 CPU**：等待条件信号或超时 |
| 典型触发入口 | 仅限竞争 **`synchronized` Monitor 锁**失败（含 `wait()` 被唤醒后重新抢锁失败） | `Object.wait()`、`Thread.join()`、`Thread.sleep(ms)`、**`LockSupport.park()`** |
| 常见认知陷阱 | 只和 JVM 内置监视器锁绑定 | **`ReentrantLock.lock()` 没抢到锁时，线程是 `WAITING` 而不是 `BLOCKED`！** |

> 🔎 **追问：为什么 `ReentrantLock` 没抢到锁不是 `BLOCKED` 状态？**

因为 `BLOCKED` 是 JVM 专门给 `monitorenter` 竞争对象头 Monitor 锁预留的状态；而 `ReentrantLock` 等 JUC 同步器是基于 AQS 在 Java 层实现的，线程抢不到锁后调用的是 `LockSupport.park()`（带超时的 `tryLock(timeout)` 调的是 `parkNanos()`），所以线程在 `jstack` 里显示为 **`WAITING (parking)`** 或 **`TIMED_WAITING (parking)`**。

### start() 与 run() 的区别

> 💡 **面试官：直接调 `run()` 和调 `start()` 有什么区别？同一个线程对象能调两次 `start()` 吗？**

- **`run()`** 只是一个普普通通的实例方法，直接调用它不会创建任何新线程，只是由当前调用线程（比如 `main` 线程）在自己当前调用栈里同步执行完。
- **`start()`** 才会把线程从 `NEW` 推进到 `RUNNABLE`，由 JVM 调用 native `start0()` 向操作系统申请新线程并分配独立虚拟机栈，再由新线程异步回调 `run()`。

同一个 `Thread` 实例**绝对不能调用两次 `start()`**。`start()` 源码开头就会检查 `if (threadStatus != 0) throw new IllegalThreadStateException();`。哪怕线程已经跑完进入 `TERMINATED` 状态，`threadStatus` 也不再是 0，想再跑任务必须新建线程或直接交给线程池。

### sleep() 与 wait() 的区别及虚假唤醒

> 💡 **面试官：`sleep()` 和 `wait()` 有什么区别？为什么 `wait()` 必须写在 `while` 循环里，不能用 `if`？**

先把两者的核心差异拆清楚：

| 对比维度 | `Thread.sleep(ms)` | `Object.wait()` / `wait(ms)` |
| - | - | - |
| 所属类 | `Thread` 静态方法 | `Object` 实例方法 |
| 是否必须在同步块内 | 不需要，随时可调 | **必须在 `synchronized` 内**，否则直接抛 `IllegalMonitorStateException` |
| **是否释放锁** | **不释放任何锁**（抱着锁睡，别人依然进不来） | **立刻释放当前锁对象的 Monitor**，进入该对象的 `WaitSet` |
| 唤醒方式 | 睡满时间自动醒，或被 `interrupt()` 打断 | 被同对象 `notify()`/`notifyAll()` 唤醒、超时或被中断 |
| 醒来后行为 | 回到 `RUNNABLE` 等调度 | 必须先从 `WaitSet` 移回竞争队列，**重新抢回 Monitor 锁**才能继续往下走 |

> 🔎 **追问：为什么 `wait()` 和 `notify()` 定义在 `Object` 类上，而不是 `Thread` 类上？**

因为 Java 里的隐式锁（Monitor）是挂在**每一个对象头**上的，而不是挂在线程上的。一个线程可能同时嵌套持有多个对象的锁，调用 `wait()` 时必须明确指定“我要释放哪把对象锁、并挂到哪个对象的等待队列上”。所以由锁对象本身来提供 `wait()` / `notify()` 才符合面向对象的归属逻辑。

> 🔎 **追问：为什么 `wait()` 外层必须用 `while` 判断条件，而不能用 `if`？**

有两个必须防住的硬原因：

1. **多等待线程被同时唤醒后，条件可能被抢先消费掉**：比如生产者调用 `notifyAll()` 唤醒了两个消费者线程 A 和 B。A 先抢到锁把队列里唯一一条数据取走了；紧接着 B 抢到锁从 `wait()` 下一行恢复执行。如果外层写的是 `if (queue.isEmpty())`，B 不会重新检查，直接去取数据就会空指针或下溢；换成 `while` 就会再检一次，发现又空了就继续老实回去 `wait()`。
2. **操作系统层的虚假唤醒（Spurious Wakeup）**：底层 POSIX 条件变量在多核信号中断场景下，即使没有任何线程调用 `notify()`，等待线程也可能被内核意外唤醒。`Object.wait()` 的官方规范明确要求必须把等待包在条件循环里：

```java
synchronized (lock) {
    while (!conditionReady) { // 必须是 while，绝不能是 if
        lock.wait();
    }
    // 确认条件成立后再执行业务逻辑
}
```

### 如何优雅中断一个线程

> 💡 **面试官：怎么安全停止一个正在运行的线程？为什么不能直接用 `Thread.stop()`？**

**绝对不能用 `Thread.stop()`**（早已被废弃，高版本 JDK 直接抛 `UnsupportedOperationException`）。`stop()` 会非常粗暴地在线程执行到任意一行指令时强行抛出 `ThreadDeath`，并**瞬间释放该线程持有的所有 Monitor 锁**——假如线程正把账户 A 扣了钱还没来得及给账户 B 加钱，半拉子脏数据会直接暴露给其他线程，彻底破坏一致性。同理 `suspend()`/`resume()` 因为挂起不放锁极易造成死锁也被废弃。

Java 采用的是**协作式中断机制（`interrupt()`）**——外部只负责“发停止信号”，由目标线程自己决定在安全点收尾退出。具体分两种情况处理：

1. **线程处于正常运行态**：调用 `t.interrupt()` 只会把该线程内部的中断标志位置为 `true`。线程在循环里定期判断 `while (!Thread.currentThread().isInterrupted())`，发现被中断后释放资源、刷盘落库，优雅退出。
2. **线程处于可中断阻塞态（`sleep` / `wait` / `join`）**：JVM 会立刻唤醒它，**先把中断标志位重置回 `false`**，然后抛出 `InterruptedException`。

> 🔎 **追问：捕获到 `InterruptedException` 后直接写个空 `catch` 或只打一行日志有什么隐患？`isInterrupted()` 和 `Thread.interrupted()` 有什么区别？**

最大的隐患是**“中断信号丢失，线程停不下来”**！因为抛出 `InterruptedException` 的那一刻，JVM 已经把中断标志位**清零**了。如果外层还有 `while (!Thread.currentThread().isInterrupted())` 循环，你把异常一吞，循环条件依然为真，线程根本不知道外面喊它停机了。

标准做法只有两种：**要么不吞异常直接往上抛**；**要么在 `catch` 块里立刻补一句 `Thread.currentThread().interrupt()` 恢复中断标志位**，把停机信号继续传递下去：

```java
while (!Thread.currentThread().isInterrupted()) {
    try {
        doWorkOrSleep();
    } catch (InterruptedException e) {
        // 关键：重新置位中断标志，避免吞掉停机信号
        Thread.currentThread().interrupt();
        break;
    }
}
```

三个易混方法一眼分清：
- `t.interrupt()`：把目标线程 `t` 的中断标志设为 `true`（若阻塞则触发异常）。
- `t.isInterrupted()`：实例方法，**只查不改**，返回当前标志位。
- `Thread.interrupted()`：静态方法，查询**当前执行线程**的标志位，并且**顺手把标志位重置为 `false`**，调用第二次就会返回 `false`。

---

## 02 volatile关键字

`volatile` 是 Java 最轻量的并发同步原语。面试里不要只停留在“保证可见性、禁止重排序”八个字，顺着 CPU 多级缓存、内存屏障、DCL 半初始化对象一路往下讲，深度立刻就出来了。

### volatile 的可见性原理与 CPU 缓存根因

> 💡 **面试官：`volatile` 关键字有什么作用？为什么普通共享变量会出现可见性问题？**

`volatile` 核心就做两件事：**保证多线程间的可见性**、**禁止特定方向的指令重排序（有序性）**；但它**不能保证复合操作的原子性**。

为什么会出现可见性问题？根子在现代计算机的**多级缓存架构**：

- CPU 算力比主存（RAM）读写快两个数量级，因此每个 CPU 核心都配了私有的 **L1 / L2 高速缓存**；为了避免 CPU 每次写内存都傻等缓存一致性应答，核心和 L1 之间还夹着异步的 **Store Buffer（写缓冲）** 和 **Invalidation Queue（失效队列）**。
- 当核心 1 上的线程 A 修改普通变量 `flag = true` 时，新值可能先攒在核心 1 的 Store Buffer 或 L1 缓存里，没立刻刷回主存；核心 2 上的线程 B 一直读自己 L1 缓存里的旧副本 `false`。
- 更常见的是 **JIT 即时编译器优化**：JIT 看到 `while (!flag) {}` 循环体内没人修改 `flag`，会直接做循环提升，把 `flag` 缓存进 CPU 寄存器里不再回内存读，导致线程 B 彻底陷入死循环。

> 🔎 **追问：加上 `volatile` 之后，底层汇编和硬件到底做了什么来保证可见性？**

从字节码到硬件指令分两步落地：

1. **字节码与编译期**：字段加上 `ACC_VOLATILE` 标记，告诉 JIT 禁止把它优化进寄存器缓存，每次读写都必须走内存路径。
2. **汇编与硬件层（以 x86-64 为例）**：在 `volatile` 变量**写操作**后面，HotSpot 会插入一条带 **`lock` 前缀的指令**（例如 `lock addl 0, (%rsp)`，充当内存屏障）。`lock` 前缀触发两个关键硬件动作：
   - **立刻排空当前核的 Store Buffer**，把最新修改刷回缓存系统并同步到主存视角。
   - **触发 MESI 缓存一致性协议的总线嗅探**：其他 CPU 核心嗅探到同一缓存行（Cache Line）地址被改写，立刻把自己本地对应的缓存行标记为 **Invalid（失效）**；等其他核心上的线程再次读取这个变量时，触发缓存未命中（Cache Miss），被迫从主存或修改核的缓存重新拉取最新值。

### 内存屏障与禁止指令重排序

> 💡 **面试官：为什么编译器和 CPU 要做指令重排序？`volatile` 又是怎么通过内存屏障禁止重排的？**

为了榨干 CPU 流水线性能、减少等待内存的空转，从源码到最终执行存在三层重排：**编译器优化重排（javac / JIT）**、**CPU 乱序发射重排**、以及**内存系统重排（Store Buffer 引起的读写感知乱序）**。

所有重排在单线程下都严守 **as-if-serial** 语义（单线程结果绝对不变），但放到多线程里，没有数据依赖的两条跨线程共享变量语句被颠倒顺序后，另一个线程就会看到违背逻辑的中间态。

JMM 抽象出 4 种内存屏障指令（`LoadLoad`、`StoreStore`、`LoadStore`、`StoreLoad`），HotSpot 按保守策略给 `volatile` 读写套上护栏：

```text
普通写 / volatile 写
  ─── [ StoreStore 屏障 ] ───  禁止上方普通写重排到下方 volatile 写之后
volatile 写
  ─── [ StoreLoad  屏障 ] ───  全能屏障：禁止上方 volatile 写与下方任意 volatile 读写重排

volatile 读
  ─── [ LoadLoad   屏障 ] ───  禁止下方普通读重排到上方 volatile 读之前
  ─── [ LoadStore  屏障 ] ───  禁止下方普通写重排到上方 volatile 读之前
普通读 / 普通写
```

面试里顺手点出一句底层架构差异会非常加分：在 **x86-64（TSO 强内存模型）** 处理器上，硬件本身就不会发生 `LoadLoad`、`LoadStore`、`StoreStore` 重排，唯独会因为 Store Buffer 出现 **写后读（`StoreLoad`）重排**，因此 x86 上 `volatile` 读几乎零额外指令开销，主要开销落在 `volatile` 写后的 `StoreLoad` 屏障（`lock` 指令）；但在 **ARM / PowerPC（弱内存模型）** 芯片（如云厂商 ARM 实例、Apple Silicon）上，4 种屏障都必须实打实下发硬件屏障指令（如 `dmb`）。

### DCL 双重检查锁定单例为何必须加 volatile

> 💡 **面试官：写一下双重检查锁定（DCL）单例模式，把“为什么检查两次”和“为什么必须加 `volatile`”讲透。**

```java
public class Singleton {
    // 必须加 volatile，防止指令重排暴露“半初始化对象”
    private static volatile Singleton instance;

    private Singleton() {}

    public static Singleton getInstance() {
        if (instance == null) {                // 第一次检查：挡住已初始化后的绝大部分读请求，免加锁
            synchronized (Singleton.class) {
                if (instance == null) {        // 第二次检查：挡住并发穿透第一层的排队线程重复 new
                    instance = new Singleton();
                }
            }
        }
        return instance;
    }
}
```

**为什么要检查两次？**
- 外层判空是**性能闸门**：实例创建好之后，99.99% 的调用直接读到非空返回，彻底避开 `synchronized` 抢锁。
- 内层判空是**安全闸门**：初始化瞬间如果线程 A 和线程 B 同时通过了外层判空，A 先抢到锁建完对象释放锁，B 接着进同步块如果不做第二次判空，就会再 `new` 一个新实例破坏单例。

**为什么 `instance` 必须加 `volatile`（三步拆解半初始化隐患）？**
`instance = new Singleton()` 并非原子指令，底层拆成三步：
1. **分配内存**：在堆上为对象划出一块空间（所有字段此时都是默认零值）。
2. **初始化对象**：执行构造方法，给成员变量赋值。
3. **建立引用**：把 `instance` 指向刚分配的堆内存地址（此时 `instance != null`）。

单线程里步骤 2 和步骤 3 没有直接依赖，JIT/CPU 可能把它们重排成 **1 → 3 → 2**。如果线程 A 刚做完 1 和 3（构造器还没跑完），线程 B 恰好走到外层 `if (instance == null)`，发现 `instance` 已经不为 `null`，**直接把还没初始化完的“半成品对象”拿去用了**，后续访问其内部成员极可能直接空指针或读到脏零值。加上 `volatile` 后，`StoreStore` 屏障死死锁住步骤 2 必须在步骤 3 写 `instance` 之前彻底完成，隐患根除。

### 为什么 volatile 不能保证 count++ 的原子性

> 💡 **面试官：既然 `volatile` 已经保证了可见性，为什么多线程执行 `volatile int count = 0; count++` 最终结果还是偏小？**

把 `count++` 拆成字节码就一目了然，它包含 **读 → 改 → 写** 三个独立步骤：
1. `getfield`：从主内存读取最新值压入线程操作数栈；
2. `iconst_1` + `iadd`：在栈顶完成加 1 运算；
3. `putfield`：把新值写回主内存。

推演丢更新的瞬间：假设当前 `count = 10`。线程 A 和线程 B 同时做完第 1 步，借助 `volatile` 的可见性，**两者都正确读到了 10**。接着线程 A 算完 11 写回主存，并让线程 B 的缓存行失效——但**线程 B 早就把 10 读进自己的操作数栈里准备运算了**，它不会回头重读内存，而是直接把栈里的 `10 + 1 = 11` 写回覆盖主存！两次自增只涨了 1。

> 🔎 **追问：那什么场景下可以单独靠 `volatile` 保证线程安全？**

必须同时满足两个严格前提：
1. **对变量的写入不依赖当前旧值**：比如纯状态开关 `volatile boolean stop = false`（只从 `false` 置 `true`），或者后台定时线程全量替换一份**不可变配置对象引用** `volatile AppConfig config = newConfig`。
2. **该变量不与其他变量共同参与不变约束**：比如 `volatile int low, high` 要维持 `low <= high`，各自独立修改依然会破坏联合约束，这种场景必须加锁。

只要涉及“先读后算再写”的复合操作，一律换 `AtomicInteger` / `LongAdder` 或加锁。

---

## 03 ThreadLocal

`ThreadLocal` 走的是“线程封闭”路线——与其大家抢同一份共享变量加锁内耗，不如每个线程发一份独立副本。面试官最爱从底层结构一路追问到“弱引用为何仍会泄漏”和“线程池异步上下文串号”。

### ThreadLocal 的底层内存结构全链路

> 💡 **面试官：`ThreadLocal` 存的值到底放在哪里？把 `Thread`、`ThreadLocal`、`ThreadLocalMap` 和 `Entry` 之间的关系讲清楚。**

很多人初学时会误以为 `ThreadLocal` 内部维护了一个 `Map<Thread, Value>`。其实 JDK 刚好**倒过来设计**：数据是存在**每个 `Thread` 对象自己内部**的！如果把所有线程的数据全塞在 `ThreadLocal` 里，一方面多线程并发读写这个大 Map 锁竞争极大，另一方面线程销毁时还得反向去清所有 `ThreadLocal` 里的记录，极易泄漏。

真实的全链路内存结构如下：

```mermaid
flowchart LR
    T["当前线程对象 Thread"] -->|"强引用 threadLocals"| M["ThreadLocalMap"]
    M -->|"强引用 table"| E["Entry 数组槽位"]
    E -.->|"弱引用 key (WeakReference)"| TL["ThreadLocal 实例"]
    E -->|"强引用 value"| V["业务 Value 对象"]
    S["栈帧 / static 静态引用"] -->|"强引用"| TL
```

核心源码细节拆解：
- 每个 `Thread` 内部都有字段 `ThreadLocal.ThreadLocalMap threadLocals`。
- 调用 `tl.set(val)` 时，先取当前线程 `Thread.currentThread()` 的 `threadLocals`，以 `tl` 自身为 Key、`val` 为 Value 写入。
- `ThreadLocalMap` 底层是 `Entry[] table` 数组（初始容量 16，**扩容阈值是 `2/3`**），每个 `Entry extends WeakReference<ThreadLocal<?>>`。
- **哈希冲突解法与魔数 `0x61c88647`**：和 `HashMap` 的“数组 + 链表/红黑树”不同，`ThreadLocalMap` 采用的是**开放地址法（线性探测）**——发生冲突时直接向后顺延找下一个空槽（到末尾就绕回下标 0），因为单线程里的 `ThreadLocal` 个数通常不多，省掉链表指针更紧凑省内存。每个 `ThreadLocal` 创建时按固定增量 **`0x61c88647`**（黄金分割斐波那契散列魔数）递增分配哈希码，能把槽位在 2 的幂次数组里打得极其均匀，碰撞率极低。

### 灵魂追问：弱引用、强引用与内存泄漏链

> 💡 **面试官：为什么 `Entry` 的 Key 用弱引用而 Value 用强引用？既然 Key 已经是弱引用了，为什么还会内存泄漏？**

把这三层逻辑串成一条线答，基本就是满分答案：

1. **为什么 Key 必须用弱引用？**
   假设在一个业务方法里临时创建了局部 `ThreadLocal`，方法执行完栈上的外部强引用就断了。如果 `Entry` 对 Key 用**强引用**，只要当前线程还活着，`Thread -> ThreadLocalMap -> Entry -> ThreadLocal` 这条强引用链就永远不断，哪怕业务代码再也拿不到这个 `ThreadLocal` 了，它和对应的 Value 也永远无法被 GC 回收。把 Key 改成**弱引用**后，只要外部强引用断开，下一次 GC 就能先回收 `ThreadLocal` 实例，同时把 `Entry` 的 Key 自动置为 `null`（相当于打上“可清理脏槽”标记）。
2. **为什么 Value 不能也设成弱引用？**
   因为绝大多数业务场景下，塞进 `ThreadLocal` 的对象（例如在拦截器里 `new UserContext(uid)` 后直接 `set` 进去）**外部没有任何其他强引用指着它**。如果 Value 也是弱引用，请求处理到一半随便触发一次 Minor GC，Value 就被收走了，下游代码 `get()` 直接拿到 `null` 崩溃！所以 Value 必须是强引用。
3. **既然 Key 是弱引用，为什么依然会内存泄漏（线程池致命链）？**
   关键在于**线程池里的核心线程常驻不死**！看这条依然稳如泰山的强引用链：
   `存活的核心线程（GC Root） -> Thread -> ThreadLocalMap -> Entry[] -> Entry(key == null) -> Value（强引用）`
   虽然 `ThreadLocal` 实例被 GC 收掉了、Key 变成了 `null`，但 **Value 依然被不死的核心线程死死拽着无法回收**，而且因为 Key 没了，业务代码永远访问不到它，只能白白烂在堆里。日积月累，尤其是存了大对象时，老年代一路涨满甚至触发 OOM。

> 🔎 **追问：`ThreadLocalMap` 不是会在 `set`、`get`、`remove` 时自动清理 `key == null` 的脏 Entry 吗，为什么还非要手动 `remove()`？**

源码确实做了两层自救机制：`expungeStaleEntry()`（探测式清理：遇到 `key == null` 就把 value 置 `null` 并将后面连续段重新哈希前移，防止线性探测链断裂）和 `cleanSomeSlots()`（启发式按对数步长抽查清理）。

但绝对不能指望它兜底，有两大死穴：
1. **清理是被动的**：如果核心线程往里放了一个大对象后，长期没再触发 `set`/`get`/`remove`，这个脏 Entry 就会一直霸占内存不放。
2. **比内存泄漏更致命的是数据串号！** 真实业务里，`ThreadLocal` 往往被声明成 `private static final`。由于静态变量本身常驻强引用，**Key 根本永远不会变成 `null`**，自动清理压根不会生效！如果请求 A 处理完没调 `remove()`，Tomcat 线程回池后接了请求 B，一旦请求 B 某条分支忘了重新 `set`，直接 `get()` 就会串号读到用户 A 的身份或租户数据，直接酿成严重安全事故。

**铁律写法**：只要用到 `ThreadLocal`，必须在最外层拦截器/切面/任务入口严格用 `try-finally` 兜底 `remove()`：

```java
public final class UserContext {
    private static final ThreadLocal<LoginUser> HOLDER = new ThreadLocal<>();

    public static void set(LoginUser user) { HOLDER.set(user); }
    public static LoginUser get() { return HOLDER.get(); }
    public static void clear() { HOLDER.remove(); }
}

// 拦截器 / 异步任务入口标准模板
try {
    UserContext.set(parsedUser);
    chain.doFilter(request, response);
} finally {
    UserContext.clear(); // 无论正常结束还是抛异常，必清理
}
```

### 跨线程上下文透传：ITL 串号坑与 TTL / TaskDecorator

> 💡 **面试官：用 `ThreadLocal` 存了用户信息和 `TraceId`，主线程把任务扔进异步线程池后子线程拿不到怎么办？换 `InheritableThreadLocal` 行不行？**

异步任务跑在线程池里的工作线程上，和主线程不是同一个 `Thread` 对象，普通 `ThreadLocal` 天然拿不到。

**直接换 `InheritableThreadLocal`（ITL）在线程池场景下是个大坑！**
- **ITL 原理**：`Thread` 里还有第二个字段 `inheritableThreadLocals`。每当执行 `new Thread()` 创建子线程时，JVM 构造函数会把父线程当前的 `inheritableThreadLocals` 浅拷贝一份塞给子线程。
- **线程池复用踩坑**：ITL **只在创建线程的那一瞬间拷贝一次**！线程池的核心线程是反复复用的，不会每次提交任务都 `new Thread()`：
  1. **旧值串号**：线程 1 最初是被请求 A 触发创建的，拷贝了 `userA`；后续请求 B 复用线程 1 时，不触发拷贝，子任务读到的竟然还是 `userA`！
  2. **更新丢失**：父线程修改了上下文再投递给已存在的池线程，子线程完全感知不到新值。

**生产级两大正解方案**：

1. **阿里开源 `TransmittableThreadLocal`（TTL）**：用 `TtlExecutors.getTtlExecutorService(pool)` 包装线程池（或挂 Java Agent 无侵入增强）。底层是经典的 **CRR 三段式机制**：
   - **Capture（捕获）**：任务提交瞬间，在父线程抓取所有 TTL 当前值的快照并绑定到包装后的 `TtlRunnable` 上。
   - **Replay（回放）**：池线程真正开始执行任务前，先备份池线程原有上下文，再把父线程快照刷进当前线程。
   - **Restore（恢复）**：任务执行结束（`finally` 块），立刻把池线程还原成回放前的干净状态，绝不污染下一个任务。
2. **Spring `TaskDecorator` 装饰器**：给 `ThreadPoolTaskExecutor` 配一个自定义 `TaskDecorator`，本质和 TTL 完全一致，轻量无额外三方包依赖，适合只透传固定几个上下文（如 `UserContext` + 日志 MDC `TraceId`）的服务：

```java
public class ContextCopyingDecorator implements TaskDecorator {
    @Override
    public Runnable decorate(Runnable runnable) {
        // 1. 提交瞬间（父线程）捕获快照
        LoginUser user = UserContext.get();
        Map<String, String> mdcMap = MDC.getCopyOfContextMap();
        return () -> {
            try {
                // 2. 执行前（子线程）回放注入
                if (user != null) UserContext.set(user);
                if (mdcMap != null) MDC.setContextMap(mdcMap);
                runnable.run();
            } finally {
                // 3. 执行完毕必须彻底清理，防止复用污染
                UserContext.clear();
                MDC.clear();
            }
        };
    }
}
```

---

## 04 线程池

线程池是 JUC 面试出现频率最高、最容易从八股直接切进线上故障排查的模块。回答时要把“7 参数 + `ctl` 位运算 + 4 段式精准推演 + 拒绝策略/异常/死锁实战坑”完整串联起来。

### ThreadPoolExecutor 七大参数与 ctl 状态机

> 💡 **面试官：`ThreadPoolExecutor` 有哪七个核心参数？它内部是怎么高效管理线程池状态和线程数量的？**

先一口气说清七大参数的职责与工程注意点：

| 参数 | 含义 | 面试实战要点 |
| - | - | - |
| `corePoolSize` | 核心常驻线程数 | 默认空闲不回收，除非显式开启 `allowCoreThreadTimeOut(true)` |
| `maximumPoolSize` | 最大允许线程数 | 队列打满后的最后一道弹性扩容防线 |
| `keepAliveTime` / `unit` | 多余空闲线程存活时长及单位 | 流量高峰过后及时把超过核心数的线程缩掉省内存 |
| `workQueue` | 阻塞任务队列 | **决定先排队还是先扩线程**，生产必须选**有界队列** |
| `threadFactory` | 线程创建工厂 | **务必自定义带业务前缀的线程名**（如 `order-async-%d`）并挂好异常处理器，出故障扫 `jstack` 一秒定位 |
| `handler` | 拒绝策略 | 队列满且线程数达上限时的背压降级兜底 |

**源码级加分点：`ctl` 32 位原子状态机**
`ThreadPoolExecutor` 没有拿两个字段分别存“线程池状态”和“当前线程数”（否则修改二者要加锁保原子性），而是用一个 32 位的 **`AtomicInteger ctl`** 按位拼接：
- **高 3 位**存线程池运行状态（`runState`），共 5 种状态且数值严格单调递增：
  - `RUNNING`（`-1 << 29`，唯一负数）：接收新任务，处理队列任务。
  - `SHUTDOWN`（`0 << 29`）：拒接新任务，继续消化完队列里已有任务。
  - `STOP`（`1 << 29`）：拒接新任务，丢弃队列任务，中断正在执行的任务。
  - `TIDYING`（`2 << 29`）：所有任务终结、工作线程归 0，即将触发 `terminated()` 钩子。
  - `TERMINATED`（`3 << 29`）：`terminated()` 执行完毕。
- **低 29 位**存当前有效工作线程数（`workerCount`），理论上限约 5.36 亿（`2^29 - 1`）。

这样只需**一次无锁 CAS**，就能同时完成状态校验和线程数增减，极其精炼。

### 线程池的工作流程

> 💡 **面试官：讲清楚任务提交进线程池后的四段式流转。如果 `core=4, max=8, queue=8`，瞬间打进来 17 个耗时很长的任务，这 17 个任务分别去了哪？**

```mermaid
flowchart TD
    A["execute() 提交任务"] --> B{"当前线程数 < corePoolSize?"}
    B -->|"是"| C["直接创建核心线程执行"]
    B -->|"否"| D{"workQueue.offer() 入队成功?"}
    D -->|"是"| E["进入阻塞队列排队（二次校验状态）"]
    D -->|"否（队列已满）"| F{"当前线程数 < maximumPoolSize?"}
    F -->|"是"| G["创建非核心线程立即执行该任务"]
    F -->|"否（达到上限）"| H["执行 RejectedExecutionHandler 拒绝策略"]
```

**17 个任务精准推演（按先后到达顺序）**：
- **任务 1 ～ 4**：线程数小于 `corePoolSize(4)`，依次创建 4 个核心线程立刻执行。注意：**即便此时已有空闲核心线程，只要总数没满 4，源码依然优先拉起新核心线程**，尽快把常驻算力预热满。
- **任务 5 ～ 12（共 8 个）**：核心线程已满，依次进入容量为 8 的 `workQueue` 排队。第 12 个进来后，队列彻底塞满。
- **任务 13 ～ 16（共 4 个）**：入队失败，且当前线程数 4 小于 `maximumPoolSize(8)`，线程池立刻扩容新建 4 个非核心线程，**直接把任务 13 ～ 16 领走执行**！（高频细节：后来的第 13 ～ 16 个任务，反而比队列里排队的第 5 ～ 12 个任务更早开始执行！）
- **任务 17**：队列满（8 个）且总线程数已达上限（8 个），直接触发**拒绝策略**。

> 🔎 **追问：源码里真的给线程贴了“核心线程”和“非核心线程”的标签吗？空闲线程是怎么回收的？**

**没有贴任何标签！** 池里所有工作线程本质都是一模一样的 `Worker` 实例。线程执行完手头任务后，都会在循环里调 `getTask()` 去队列拿下一个任务，区别只在超时策略：
- 当 `workerCount > corePoolSize`（或开启了 `allowCoreThreadTimeOut`）时，调用带超时的 **`workQueue.poll(keepAliveTime, unit)`**；超时拿不到任务就返回 `null`，这个 `Worker` 跳出循环自然结束消亡。
- 否则调用无限阻塞的 **`workQueue.take()`** 一直挂起等活干。

所以一旦高峰过去，只要总线程数大于 `corePoolSize`，**谁先闲到超时谁就先被回收**，并不区分谁是最初建的那批线程。

### 阻塞队列选型、Executors 禁用原因与拒绝策略暗坑

> 💡 **面试官：几种常见阻塞队列怎么选？为什么规范严禁直接用 `Executors`？四种拒绝策略在线上有哪些容易踩的坑？**

先看常见阻塞队列对比：

| 队列 | 底层与界限 | 核心特点与选型建议 |
| - | - | - |
| `ArrayBlockingQueue` | 数组、强制有界 | 内存连续，但入队和出队**共用一把 `ReentrantLock`**，极高吞吐下读写互抢锁；适合容量明确且中等吞吐场景 |
| `LinkedBlockingQueue` | 链表、默认无界（`Integer.MAX_VALUE`） | **两把锁分离（`putLock` / `takeLock`）**，入队出队可并行，吞吐高于 `ArrayBlockingQueue`；**生产用时必须手动传入有界容量** |
| `SynchronousQueue` | 容量为 0 的直接交接队列 | 不存任何元素，每来一个任务必须立刻有空闲线程接盘，否则马上扩线程或拒绝；适合短平快异步任务 |
| `DelayedWorkQueue` / `PriorityBlockingQueue` | 二叉堆、自动扩容无界 | 支持延迟/优先级调度，同样要注意任务无限堆积引发 OOM |

**为什么严禁直接用 `Executors` 创建线程池？**
- `newFixedThreadPool` 和 `newSingleThreadExecutor`：底层用无参 `LinkedBlockingQueue`（容量 21 亿），下游变慢时任务疯狂堆积把堆内存吃爆直接 **OOM**。
- `newCachedThreadPool` 和 `newScheduledThreadPool`：`maximumPoolSize` 为 `Integer.MAX_VALUE`，突发洪峰会疯狂创建成千上万个线程，直接打爆 CPU 上下文切换或堆外线程栈 OOM。

**四种内置拒绝策略，重点扒透 `CallerRunsPolicy` 和静默丢弃的线上大坑**：
1. **`AbortPolicy`（默认）**：直接抛 `RejectedExecutionException`。适合核心业务（下单、支付），快速失败配合监控告警。
2. **`DiscardPolicy` / `DiscardOldestPolicy`**：静默丢弃当前任务或队列最老任务。仅限日志采集、非关键埋点——**隐藏巨坑**：如果你是用 **`submit()`** 提交的且外部调了 `future.get()`（没设超时），一旦任务被静默丢弃，那个 `FutureTask` 永远不会完成，调用线程会**永久卡死**！
3. **`CallerRunsPolicy`（调用方回退执行）的线上致命坑**：表面看它“不丢任务 + 自动限流反压”很优雅，但只要用错调用方线程，分分钟引发雪崩：
   - **拖死 Web 容器主链路**：在 Tomcat HTTP 接口线程里把慢任务交给配了 `CallerRunsPolicy` 的异步池，池子一满，慢任务直接回退到 **Tomcat Worker 线程**同步跑，瞬间把整个微服务的 HTTP 线程池占满不可用！
   - **触发 MQ 消费组无限 Rebalance**：在 Kafka 消费者拉取线程里配了 `CallerRunsPolicy`，耗时任务回退卡住消费线程，超过 `max.poll.interval.ms` 后被 Broker 判定失联踢出消费组，全组反复 Rebalance 雪崩！
   - **生产正确破局**：对于“绝不能丢、又绝不能阻塞上游主线程”的核心任务，应**自定义拒绝策略**——先做异步持久化兜底（写本地表或发补偿 MQ，由后台定时任务重试），同时触发高优告警和限流。

### execute() 与 submit() 吞异常坑，以及 CompletableFuture 饥饿死锁

> 💡 **面试官：`execute()` 和 `submit()` 除了有没有返回值，线上还有什么容易忽略的差别？**

- **`execute(Runnable)`**：只接 `Runnable`，任务里抛未捕获运行时异常时，会直接冒出给线程的 `UncaughtExceptionHandler`（默认打印完整堆栈），同时该 `Worker` 线程销毁并补建新线程。
- **`submit(Runnable/Callable)`**：内部把任务包成 `FutureTask`，**所有异常全被 `try-catch` 拦截装进了 `Future` 对象里**。只要调用方忘了调 `future.get()`，哪怕里面天天抛空指针，日志里连半行报错都不会出现，排查起来极其折磨人。

> 🔎 **追问：线上用 `CompletableFuture` 做异步编排时，为什么把父子任务丢进同一个有界线程池，流量一上来服务就彻底假死了？**

这是非常经典的**线程池饥饿死锁（Thread Starvation Deadlock）**，推演一遍就完全明白：

1. 假设一个业务线程池 `pool` 配了 `core = max = 4`、有界队列容量 100。
2. 并发打进来 4 个外部请求，提交 4 个**父任务**，瞬间把 4 个工作线程全部占满。
3. 每个父任务执行到一半，为了并发查下游，又用 `CompletableFuture.supplyAsync(..., pool)` 往**同一个 `pool`** 提交了子任务，随后父任务原地调用 `subFuture.join()` 同步等待子任务结果。
4. 此时 4 个子任务全进到 `workQueue` 里乖乖排队，但 **4 个工作线程全被父任务死死占着等 `join()`**，谁也没空去队列领子任务执行——**父等子出队，子等父腾线程**，形成完美死锁，队列后面的请求越积越多，整个模块彻底假死！

**工程落地三道铁律**：
1. **父子任务物理隔离线程池**：外层编排池和内层叶子 RPC/IO 池必须拆成两个独立线程池，**绝不允许在同一个线程池内嵌套 `join()` / `get()`**。
2. **禁止让 `CompletableFuture` 裸跑默认的 `ForkJoinPool.commonPool()`**：整个 JVM 共享一个 `commonPool`（默认线程数 `CPU核数 - 1`），它原本是为 CPU 密集型无阻塞计算设计的，一旦塞进阻塞网络 IO，会连带把进程里所有并行流和其他异步逻辑全部饿死。
3. **优先全链非阻塞编排 + 强制超时**：能用 `thenCompose` / `thenCombine` 异步回调拼接就不在线程里同步 `join()`；必须同步聚合时一律带超时（`get(timeout, unit)` / JDK 9+ `orTimeout()`）。

### 参数估算、动态调参及优雅关闭

> 💡 **面试官：线上线程池参数怎么估算才靠谱？上线后流量模型变了怎么办？服务发版时怎么优雅关闭线程池？**

**1. 别死背“核数乘 2”，按“公式定初值 + 压测调收敛”答**：
- **CPU 密集型**（加密、压缩、纯计算）：初值 `CPU 核数 + 1`（多 1 个顶替偶发缺页中断，开多了徒增上下文切换）。
- **IO 密集型**（RPC、查 DB、调三方）：经典理论估算 `CPU 核数 × (1 + 平均等待时间 / 平均计算时间)`（俗称 `2 * N_cpu` 或按 80%～90% IO 阻塞率换算）。
- **工程落地重点**：单台容器上往往同时跑着 Tomcat 池、DB 连接池和多个业务线程池，不可能每个都按整机满核去算。正确做法是**先设合理有界队列兜住内存上限**，然后压测盯紧 4 个监控指标——**活跃线程占比、队列积压长度、接口 P99 耗时、CPU 负载与拒绝次数**——结合业务 SLA 反复微调。

**2. 动态调参（不重启秒级扩缩容）**：
`ThreadPoolExecutor` 原生开放了 `setCorePoolSize()`、`setMaximumPoolSize()`、`setKeepAliveTime()` 等运行期调参接口。成熟微服务通常接入动态线程池组件（如 DynamicTp、Hippo4j，或基于 Nacos/Apollo 监听配置推送）：
- 监听配置变更实时改写核心/最大线程数（源码细节：扩容时先调大 `max` 再调大 `core`，缩容时先调小 `core` 再调小 `max`，避免 `core > max` 校验异常）。
- 自定义可调容量的阻塞队列（如复刻 `LinkedBlockingQueue` 把 `capacity` 去掉 `final`），实现队列长度运行期动态伸缩，并在队列水位或活跃度超阈值时提前告警。

**3. 优雅停机（两阶段 `shutdown` + `shutdownNow` 兜底）**：
- `shutdown()`：温柔关池，状态切 `SHUTDOWN`，拒接新任务但把队列里已接收的任务跑完。
- `shutdownNow()`：强制关池，状态切 `STOP`，清空队列返回未执行任务列表，并对正在跑的线程调用 `interrupt()`。

生产停机钩子标准范式：

```java
executor.shutdown(); // 1. 停止接收新任务，等待存量任务消化
try {
    if (!executor.awaitTermination(30, TimeUnit.SECONDS)) {
        // 2. 超时仍未停完，发中断强停并记录未执行的任务做补偿
        List<Runnable> dropped = executor.shutdownNow();
        log.warn("线程池强制关闭，未执行任务数={}", dropped.size());
    }
} catch (InterruptedException e) {
    executor.shutdownNow();
    Thread.currentThread().interrupt();
}
```

---

## 05 AQS原理

AQS（`AbstractQueuedSynchronizer`）是 JUC 几乎所有锁与同步器的地基。把 `state`、CLH 队列和 `LockSupport` 吃透后，`ReentrantLock`、`Semaphore`、`CountDownLatch` 甚至读写锁的源码逻辑都能一眼看穿。

### AQS 的核心骨架：state、CLH 双向队列与 LockSupport

> 💡 **面试官：AQS 底层是怎么设计出一套通用同步框架的？核心由哪几部分组成？**

AQS 运用了经典的**模板方法模式**：它把“并发抢锁失败怎么排队、怎么安全挂起、释放后怎么唤醒、怎么响应中断和超时”这些最容易写错的骨架逻辑全部写死在父类里，只把“资源算不算抢到、怎么释放”抽成钩子方法（独占模式 `tryAcquire`/`tryRelease`、共享模式 `tryAcquireShared`/`tryReleaseShared`）交给子类定制。

它的底层由**三大核心支柱**撑起：

1. **`volatile int state` 同步状态**：靠 `volatile` 保证可见性，靠 `Unsafe`/`VarHandle` 的 CAS 保证原子更新。不同工具给它赋予不同语义：
   - `ReentrantLock`：`0` 代表锁空闲，`> 0` 代表被占用且数值就是**重入次数**。
   - `Semaphore`：当前剩余可用的**许可证数量**。
   - `CountDownLatch`：尚未归零的**倒计数**。
   - `ReentrantReadWriteLock`：把 32 位 `state` 一分为二——**高 16 位记录读锁（共享）次数，低 16 位记录写锁（独占）重入次数**。
2. **CLH 变体双向 FIFO 同步队列**：由 `head`（哑元哨兵节点，代表当前持锁或刚释锁的节点）和 `tail` 指针维护。抢锁失败的线程会被封装成 `Node` 节点通过 CAS 尾插进队列，每个节点关键字段有 `thread`、`prev`、`next` 和状态位 `waitStatus`：
   - `CANCELLED (1)`：线程已超时或被中断取消等待，会被清理出队。
   - `SIGNAL (-1)`：最核心状态，代表“**我的后继节点已休眠，等我释放锁时必须负责唤醒它**”。
   - `CONDITION (-2)`：当前节点正待在 `Condition` 条件队列里，不在主同步队列中。
   - `PROPAGATE (-3)`：共享模式下把唤醒状态向后传播给后续共享节点。
3. **`LockSupport.park()` / `unpark(thread)` 精准挂起唤醒**：
   底层依赖单线程“许可（permit，上限为 1）”，比 `Object.wait/notify` 灵活得多：**无需先持有 Monitor 锁即可精准唤醒指定线程**，而且就算 **`unpark()` 先于 `park()` 执行也不会丢信号死锁**（提前发的 permit 会缓存着，下次 `park()` 消费掉直接返回）。

> 🔎 **追问：AQS 唤醒后继节点时，如果发现 `head.next` 为空或已取消，为什么源码要从 `tail` 指针反向往前遍历找人，而不是直接顺着 `next` 往后找？**

这是一个很能体现源码功底的问题。看节点 CAS 入队 `addWaiter` / `enq` 的三行核心顺序：
1. `node.prev = pred;`（先把新节点前驱连上旧尾节点）
2. `compareAndSetTail(pred, node);`（原子把 `tail` 指向新节点）
3. `pred.next = node;`（最后才把旧尾节点 `next` 指向新节点）

步骤 2 和步骤 3 **并不是原子的**！在这个微小的时间窗口里，新节点其实已经正式入队成为 `tail` 了，但前驱的 `pred.next` 此时还是 `null`！如果顺着 `next` 往后遍历，就会直接漏掉这个刚入队的线程；而 **`prev` 指针是在 CAS 入队前就百分百建稳的**，从 `tail` 沿着 `prev` 反向往前扫，绝对不会遗漏任何等待节点。

### ReentrantLock 公平锁与非公平锁的源码级差异

> 💡 **面试官：`ReentrantLock` 的公平锁和非公平锁在 AQS 实现上差了什么？为什么默认非公平锁、它的吞吐为什么高这么多？**

`ReentrantLock` 内部有继承自 AQS 的抽象类 `Sync` 和两个子类 `NonfairSync`（默认）与 `FairSync`，两者差异精准落在两处：
1. **入口抢锁**：非公平锁进 `lock()` 后**先直接 `CAS(0 -> 1)` 插队抢一次**，抢不到才走 `acquire(1)`；公平锁老老实实直接走 `acquire(1)`。
2. **`tryAcquire()` 内部**：发现 `state == 0` 锁刚好空闲时，**公平锁会多调一句 `!hasQueuedPredecessors()`** 检查同步队列里前面有没有人在排队——只要队列里有人在等，新线程绝不插队，乖乖去队尾排队；非公平锁根本不管队列，直接再次 CAS 强抢。

> 🔎 **追问：很多人说非公平锁快只是因为“少查了一次队列”，真实核心原因是什么？**

少查一次队列微不足道，真正把吞吐量拉开差距的原因是**大幅减少了操作系统层的线程上下文切换（Context Switch）**！

还原一下现场：线程 A 刚刚释放锁，准备 `unpark()` 唤醒队头正睡着的线程 B。但线程 B 从内核休眠态被唤醒、重新排队拿到 CPU 时间片、恢复上下文和缓存，通常需要好几微秒的空窗期。
- **非公平锁**：如果这几微秒里，刚好有一个**正热乎跑在 CPU 上的线程 C** 来抢锁，非公平锁放行 C 直接插队拿到锁；如果临界区代码很短，很可能在 B 还没彻底醒过来之前，C 都已经跑完释放锁了——**零上下文切换开销，单位时间吞吐直接大涨**！
- **公平锁**：即便 C 正在 CPU 上跑着，也必须强行把它挂起丢去队尾排队，全员干等慢吞吞苏醒的 B，结果每次交接锁几乎都伴随一次完整的挂起与唤醒切换。

当然非公平锁在极端高竞争下可能出现队里线程**饥饿**；只有业务对“先来后到顺序”有强要求时，才需要显式传 `new ReentrantLock(true)`。

### Condition 多条件队列与同步队列节点转移

> 💡 **面试官：`ReentrantLock` 怎么靠 `Condition` 实现精准唤醒？条件队列和 AQS 同步队列之间节点是怎么流转的？**

`synchronized` 的每个对象 Monitor 只有一个 `WaitSet`，生产者消费者共用一把锁时调 `notifyAll()` 会把两拨人全吵醒白白抢锁。而 `ReentrantLock` 可以创建多个 `Condition`（例如 `notFull` 和 `notEmpty`），每个 `ConditionObject` 内部各自维护一条**单向条件等待队列**（`firstWaiter` / `lastWaiter`）。

```mermaid
flowchart LR
    A["线程持有锁执行业务"] -->|"调用 condition.await()"| B["入队 Condition 单向条件队列并彻底释放锁后 park"]
    B -->|"其他持锁线程调用 condition.signal()"| C["将条件队列头节点转移到 AQS 双向同步队列尾部"]
    C -->|"同步队列前驱释放锁唤醒"| D["重新抢回锁并恢复原重入次数，从 await() 处继续执行"]
```

核心源码流转三步走：
1. **`await()`（调用前必须已持锁）**：把当前线程封装成 `CONDITION (-2)` 节点尾插进该 `Condition` 的单向队列 → 调用 `fullyRelease()` 把当前持有的重入锁**一次性全释放**（并记下原来的重入数 `savedState`，顺便唤醒主同步队列的后继） → 调 `LockSupport.park()` 挂起。
2. **`signal()`（调用前必须已持锁）**：把条件队列的**头节点摘出来**，把它的 `waitStatus` 从 `CONDITION` 改回 `0`，通过 `enq()` **无缝转移到 AQS 主同步队列的尾部**（注意：`signal()` 不会立刻把锁给它，只是给它恢复排队抢锁的资格）。
3. **重获锁继续执行**：等它在主同步队列里重新抢到锁之后，把之前记下的重入次数 `savedState` 恢复，正式从 `await()` 处返回往下执行。

### CountDownLatch、CyclicBarrier 与 Semaphore 对比选型

> 💡 **面试官：`CountDownLatch`、`CyclicBarrier` 和 `Semaphore` 底层都是 AQS 吗？各自解决什么问题、怎么选？**

先纠偏一个高频面试坑：**`CountDownLatch` 和 `Semaphore` 确实直接继承 AQS（共享模式），但 `CyclicBarrier` 并不是直接继承 AQS**，它内部是组合了一把 `ReentrantLock` 和一个 `Condition` 来实现的——每来一个线程加锁把 `count--`，没归零就 `trip.await()` 挂起，直到最后一个线程减到 0 时执行可选的栅栏回调 `barrierCommand`、重置 `count = parties` 切到下一代 `Generation`，然后 `trip.signalAll()` 全员放行。

| 工具类 | 底层实现 | 计数机制 | 可否循环复用 | 协作模式 | 典型后端业务场景 |
| - | - | - | - | - | - |
| `CountDownLatch` | AQS 共享模式 | 倒计数归 0 放行 | **一次性**，归 0 后不可重置 | **一等多 / 多等一** | 主线程并发查商品、库存、优惠券多个 RPC 后 `await(timeout)` 聚合结果；压测发令枪齐发 |
| `CyclicBarrier` | `ReentrantLock + Condition` | 凑齐 `parties` 个线程同时放行 | **可循环自动重置**，支持 `reset()` | **多等多（齐步走）** | 分阶段并行批处理：多线程各算一片数据，到栅栏点齐平汇总，再一起跑下一批 |
| `Semaphore` | AQS 共享模式 | 许可证 `acquire()` 减 1、`release()` 加 1 | 持续归还复用 | **并发度限流** | 保护下游脆弱三方接口或固定数量硬件连接池，限制最大并发访问线程数 |

> 🔎 **追问：使用 `Semaphore` 时有一个特别容易写错的 Bug 是什么？**

**没有成功拿到许可却在 `finally` 里误调 `release()`！** `Semaphore.release()` 源码里根本不管当前线程之前有没有调过 `acquire()`，直接无条件把 `state` 加 1。假如代码写成 `try { sem.acquire(); ... } finally { sem.release(); }`，一旦线程在等待许可时被中断抛出 `InterruptedException`，跳进 `finally` 依然白白多发了一张许可证，限流上限就会悄悄突破！正确写法是把 `sem.acquire()` 写在 `try` 块**之前**，确保拿到许可才进 `try-finally`。

---

## 06 CAS与原子类

CAS 是整个 JUC 无锁并发的发动机——无论是 AQS 改 `state`、`ConcurrentHashMap` 插入桶头节点，还是各类原子计数器，底层全靠它撑着。面试官通常会顺着硬件原理、三大缺陷、ABA 真实事故一路挖到 `LongAdder` 防伪共享。

### CAS 的硬件级实现与 volatile 配合

> 💡 **面试官：CAS 为什么不加锁就能保证“比较并交换”本身是原子的？底层靠什么实现？**

CAS（Compare And Swap）需要三个参数：**内存位置当前值 `V`**、**线程预期旧值 `A`**、**打算写入的新值 `B`**。仅当 `V == A` 时才把内存值更新为 `B`，否则更新失败（通常在 `do-while` 循环里重新读最新值自旋重试）。

它的原子性并非软件模拟，而是直接下沉到了 CPU 硬件指令：
- Java 里的 `AtomicInteger` 等原子类底层调用 `Unsafe.compareAndSwapInt`（JDK 9+ 演进为 `VarHandle`），HotSpot 在 C++ 层面最终编译成一条 CPU 原子指令——以 x86-64 为例，就是 **`lock cmpxchg`**。
- **单核 vs 多核**：`cmpxchg` 本身在单核上不会被指令内打断；到了多核架构，JVM 会自动在前面加上 **`lock` 前缀**。现代 CPU 遇到 `lock` 前缀时，只要数据落在单个缓存行内，会优先使用代价极低的**缓存锁（Cache Locking）**（借助 MESI 协议锁住当前缓存行修改权，阻止其他核心并发改写），只有跨缓存行或无法缓存时才退化回锁整个内存总线的**总线锁（Bus Lock）**。
- **别漏掉 `volatile` 搭档**：`AtomicInteger` 的底层值定义是 `private volatile int value;`。必须用 `volatile` 保证每次 CAS 失败重试读取到的预期旧值都是主存最新可见值，否则线程抱着陈旧本地缓存永远比对失败。

### CAS 的三大缺陷与适用边界

> 💡 **面试官：既然 CAS 无锁没有线程挂起开销，为什么不全用 CAS 替代锁？**

CAS 只适合**低到中度竞争、临界区极短**的更新，一旦超出边界会立刻暴露三大硬伤：
1. **高竞争下 CPU 自旋空转飙高**：比如上百个线程死磕同一个热点计数器，同一瞬间只能成功 1 个，其余线程全在 `while` 循环里高频重试白烧 CPU，系统吞吐反而断崖式跌过互斥锁。
2. **天然只能保单个变量的原子性**：没法直接把 `balanceA` 和 `balanceB` 两个独立变量放进一次 CAS 里同时原子改掉。遇到多字段联合修改，要么把多个字段封装进一个**不可变对象**交给 **`AtomicReference`** 整体 CAS 替换引用，要么直接上锁。
3. **ABA 问题**：只检查值是否相等，察觉不到中间已经被别人改过又改回来的历史变化。

### ABA 问题

> 💡 **面试官：什么是 ABA 问题？别只说“A 变成 B 又变回 A”，举一个真会导致线上事故的例子，再说怎么解。**

如果只是单纯给计数器加 1，值从 10 变 11 又变回 10 往往无伤大雅；但只要业务涉及**状态机流转、资金幂等校验或无锁数据结构节点复用**，ABA 就会酿成严重事故：

- **业务状态机事故**：一张审批单当前状态是“待审批（A）”。线程 1 准备执行审批通过 `CAS(A -> 已通过)`，中途被挂起；期间发起人把单子撤回修改金额（状态变“草稿 B”），改大金额后又重新提交变回“待审批（A）”；线程 1 醒来看到状态还是 A，CAS 成功直接把**改大金额后的新单子**给批过了！
- **无锁栈/链表结构破坏**：无锁栈顶原本是 `A -> B -> C`，线程 1 准备弹栈 `CAS(head: A -> B)`。中途线程 2 把 `A` 和 `B` 都弹出并释放，又把同一块复用地址的节点 `A` 重新压栈变成 `A -> C`。线程 1 醒来看到栈顶还是 `A`，CAS 成功把栈顶改成了早已失效游离的 `B`，整条链直接断掉丢数据！

**核心解法：值 + 单调递增版本号绑定比对**
- **`AtomicStampedReference<V>`**：底层把对象引用 `reference` 和一个整型版本号 `int stamp` 打包进内部不可变对象 `Pair<T>`。每次执行 `compareAndSet(expectedRef, newRef, expectedStamp, newStamp)` 时，同时校验引用和版本号；只要被修改过，版本号就单调加 1，哪怕值绕回了 A，版本号已从 1 变 3，旧线程的 CAS 必然失败。
- **`AtomicMarkableReference<V>`**：如果业务不关心改过多少次，只关心“有没有被动过”（布尔标记 `boolean mark`），可用它代替整型版本号。
- 这和数据库里的乐观锁（`UPDATE ... SET version = version + 1 WHERE id = ? AND version = ?`）是完全相同的工程思路。

### 原子类家族与 LongAdder 高并发快一个量级的秘密

> 💡 **面试官：JUC 常见原子类怎么分类？高并发打点统计时，为什么 `LongAdder` 比 `AtomicLong` 快一个量级？**

JUC 原子类通常分四大类：
- **基本类型**：`AtomicInteger`、`AtomicLong`、`AtomicBoolean`。
- **数组类型**：`AtomicIntegerArray`、`AtomicLongArray`、`AtomicReferenceArray`（原子更新数组指定下标）。
- **引用类型**：`AtomicReference`、`AtomicStampedReference`、`AtomicMarkableReference`。
- **字段更新器**：`AtomicIntegerFieldUpdater`、`AtomicLongFieldUpdater`、`AtomicReferenceFieldUpdater`——直接通过反射原子更新普通类里的某个 `volatile`（且非 `static`/`final`）字段，避免给百万级业务对象每个都多套一层原子类包装对象，**大幅省内存**（Netty 的引用计数大量用它）。

**重点深挖：`LongAdder`（继承自 `Striped64`）高并发碾压 `AtomicLong` 的两张王牌**

1. **分段热点打散（`base + Cell[]`）**：
   - `AtomicLong` 所有线程全挤在同一个 `value` 上抢 CAS，高并发下冲突率极高、大量自旋空转。
   - `LongAdder` 借鉴了分治思想：**低竞争无冲突时**，直接 CAS 更新单一 `base` 变量，和 `AtomicLong` 一样轻；**一旦发生 CAS 冲突**，懒初始化一个 `Cell[]` 数组（初始容量 2，持续冲突时按 2 倍扩容，上限不超过 CPU 核数），每个线程按自己的探针哈希（`ThreadLocalRandom.getProbe()`）落到不同的 `Cell` 槽里各自累加，把百个线程抢 1 个热点拆成各玩各的槽！最后调用 `sum()` 时，把 `base + 所有非空 Cell.value` 汇总求和即可。
2. **`@Contended` 填充缓存行，根除“伪共享（False Sharing）”**：
   - **什么是伪共享？** CPU 缓存不是按字节同步，而是按 **64 字节一个缓存行（Cache Line）**管理一致性。一个 `long` 只有 8 字节，`Cell[0]` 和 `Cell[1]` 在内存里紧挨着，极易落在**同一个 64 字节缓存行**内。此时核心 1 改 `Cell[0]` 会通过 MESI 协议把整条缓存行置为无效，导致正在改 `Cell[1]` 的核心 2 虽然压根没碰 `Cell[0]`，却被迫反复 Cache Miss 重载缓存，多核加速直接失效！
   - `LongAdder` 在 `Cell` 类上标注了 **`@Contended`**（`jdk.internal.vm.annotation.Contended`），JVM 会自动在字段前后各填充 128 字节空白（避开相邻行硬件预取），让每个 `Cell` 独占独立缓存行，彻底消灭核间干扰。

> 🔎 **追问：`LongAdder` 这么强，能直接全面替代 `AtomicLong` 吗？**

**不能！** 记住它的两个边界：
1. **`sum()` 是弱一致性快照**：求和遍历 `Cell[]` 时并不加全局锁，遍历过程中别的线程仍在并发累加，拿到的不是某个绝对瞬间的精确值，非常适合**QPS 统计、监控指标打点、耗时累加**。
2. **不支持精确的原子 CAS 序列号或扣减判断**：需要生成严格递增全局 ID、或者扣减库存必须精确判断不能扣成负数时，必须用 `AtomicLong` 或锁。

---

## 07 synchronized与Lock

`synchronized` 在 JDK 6 之后早已不是“重量级慢锁”的代名词，但从 JDK 15 默认关闭偏向锁、再到 JDK 21 虚拟线程带来的新变化，面试官非常喜欢拿这一章测试你的知识库是不是停留在十年前。

### synchronized 底层原理：字节码与 ObjectMonitor

> 💡 **面试官：`synchronized` 修饰代码块和方法在字节码层面有什么区别？底层的 `Monitor` 监视器怎么运作？**

先明确锁归属（以及一个高频踩坑点）：
- 修饰**实例方法**：锁当前对象实例 `this`；
- 修饰**静态方法**：锁当前类的 `Class` 对象；
- 修饰**代码块**：锁括号里指定的对象。
- **避坑提醒**：**千万别拿字符串字面量、`Integer`（-128～127 常量池复用）或中途会被重新赋值的可变引用当锁对象**，否则要么跟其他无关业务撞到同一把锁莫名互相阻塞，要么引用一换锁直接失效！通常用 `private final Object lock = new Object();`。

**字节码层面区别**：
- **同步代码块**：编译后在入口插一条 `monitorenter`，出口插**两条 `monitorexit`**——第一条管正常结束释锁，第二条配在异常表（`Exception table`）里，确保抛异常也能自动释放锁，绝不漏锁死锁。
- **同步方法**：不生成显式指令，而是在方法的访问标志上打一个 **`ACC_SYNCHRONIZED`** 标记，JVM 调用方法时识别该标记自动加锁与异常解锁。

**HotSpot `ObjectMonitor` 核心结构（C++ 层）**：
- `_owner`：当前抢到锁的线程指针。
- `_recursions`：重入计数（同线程每重入一次 +1，退出一次 -1，归 0 才真正释放）。
- `_cxq`（竞争栈）与 `_EntryList`（竞争队列）：抢锁失败的线程先 CAS 压入 `_cxq`，再逐步移入 `_EntryList` 排队等锁（线程呈 `BLOCKED` 状态）。
- `_WaitSet`：调 `wait()` 释锁后进入的等待集合（线程呈 `WAITING` / `TIMED_WAITING` 状态）。

### synchronized的锁升级机制

> 💡 **面试官：把 `synchronized` 的锁升级全过程讲透。对象头 Mark Word 里是怎么记录锁状态的？**

HotSpot 64 位对象头里的 **Mark Word（64 bit）** 会随着锁状态动态复用比特位：

| 锁状态 | 偏向标志位（1 bit） | 锁标志位（2 bit） | Mark Word 主体存储内容 |
| - | - | - | - |
| 无锁 | `0` | `01` | 25 bit 未使用 + 31 bit `identityHashCode` + 4 bit GC 分代年龄 |
| 偏向锁（JDK 6～14） | `1` | `01` | 54 bit 偏向线程 ID + 2 bit Epoch + 4 bit GC 分代年龄 |
| 轻量级锁 | — | `00` | 62 bit 指向当前持锁线程栈帧 `Lock Record` 的指针 |
| 重量级锁 | — | `10` | 62 bit 指向堆外/C++ `ObjectMonitor` 对象的指针 |

```mermaid
flowchart LR
    A["无锁（标志位 0 / 01）"] -->|"单线程首次进入（仅旧版开启偏向）"| B["偏向锁（标志位 1 / 01，记线程 ID）"]
    B -->|"出现其他线程访问，安全点撤销"| C["轻量级锁（标志位 00，栈帧 Lock Record + CAS）"]
    A -->|"JDK 15+ 默认直接进入"| C
    C -->|"CAS 竞争失败或自适应自旋耗尽"| D["重量级锁（标志位 10，ObjectMonitor 内核挂起）"]
```

**四阶段完整流转**：
1. **无锁 → 偏向锁（Biased Lock）**：假设同步块始终只有**同一个线程**反复进出。首次加锁时做一次 CAS 把线程 ID 写入 Mark Word，后续同一线程再进同步块只需简单比对线程 ID，**连 CAS 都不用做**。
   - **隐藏细节（`hashCode` 冲突）**：Mark Word 里放线程 ID 的位原本用来存 `identityHashCode`。一旦对象调用过原生 `hashCode()`，就**彻底失去偏向资格**直接走轻量级锁；如果已在偏向锁中调用 `hashCode()`，甚至会直接膨胀成重量级锁（把哈希码托管到 `ObjectMonitor` 中）。
2. **偏向锁撤销 → 轻量级锁（Lightweight Lock）**：只要有第二个线程来访问，JVM 就得在**全局安全点（STW）**暂停原偏向线程检查状态——如果原线程还在同步块内，就撤销偏向并升级为轻量级锁。
   - 轻量级锁面向**多线程错峰交替执行、无实际并发冲突**的场景：线程在自己当前栈帧划出一块 `Lock Record`，把对象原来的 Mark Word 备份进去（`Displaced Mark Word`），再用 **CAS** 尝试把对象头改指向自己栈帧的 `Lock Record`。成功即持锁，全程在用户态完成，无内核切换；解锁时再用 CAS 把原 Mark Word 换回去。
3. **轻量级锁膨胀 → 重量级锁（Heavyweight Lock）**：如果线程替换 Mark Word 时 CAS 失败（说明真的发生**多线程同时争抢**），会先尝试**自适应自旋**（JDK 6 起不再固定旋 10 次，而是按上一次自旋成功率动态调节圈数：上次旋成功就多旋几圈，常失败就直接跳过省 CPU）；自旋仍拿不到锁，就正式膨胀为重量级锁，关联 `ObjectMonitor`，抢不到锁的线程经由操作系统互斥原语（如 Linux `futex`）切入内核态挂起阻塞。

> 🔎 **追问：为什么 JDK 15（JEP 374）起默认关闭了偏向锁，后续 JDK 干脆移除了它？**

这道题答出来能直接证明你在持续跟进 JVM 演进，三大原因非常扎实：
1. **历史包袱已消退**：偏向锁最初是为了挽救 `Vector`、`Hashtable` 这些全方法加 `synchronized` 的古早集合；现代 Java 开发早都用无锁单线程集合和 `ConcurrentHashMap`，真正需要加 `synchronized` 的临界区大多本来就有多线程竞争。
2. **偏向撤销代价太贵（触发 STW）**：在现代多核高并发微服务里，稍微一有线程竞争就触发偏向撤销，需要全进程停到 **Global SafePoint**，一次 STW 的停顿损耗远高于省下来那几次单线程 CAS！
3. **代码维护负担重且阻碍新特性**：偏向锁让 HotSpot 同步代码极度复杂，并且阻碍对象头压缩（Project Lilliput）和虚拟线程等新架构落地。所以在 JDK 17 / 21 生产环境里，加锁默认直接走 **无锁 → 轻量级锁 → 重量级锁**。

> 🔎 **追问：JIT 编译器还对 `synchronized` 做了哪些额外优化？锁真的绝对不能降级吗？**

- **锁消除（Lock Elimination）**：JIT 借助**逃逸分析**确认锁对象只在方法内部创建、绝不会逃逸给其他线程（比如局部 `new StringBuffer().append()`），编译时直接把加锁代码抹掉。
- **锁粗化（Lock Coarsening）**：把循环体内连续对同一对象反复加锁解锁的代码，合并成循环外只加一次大锁，减少无效开销。
- **锁降级真相**：业务运行期间基本视为单向升级（避免反复降级又竞争升级抖动）；不过在 HotSpot 的 STW 安全点清理期间，如果某个 `ObjectMonitor` 长期彻底空闲无人等待，JVM 确实会回收释放它使对象恢复无锁状态（Monitor Deflation）。

### synchronized vs ReentrantLock vs ReadWriteLock / StampedLock 选型边界

> 💡 **面试官：实际后端开发里，怎么在 `synchronized`、`ReentrantLock`、`ReentrantReadWriteLock` 和 `StampedLock` 之间做选择？**

| 对比维度 | `synchronized` | `ReentrantLock` | `ReentrantReadWriteLock` | `StampedLock`（JDK 8） |
| - | - | - | - | - |
| 实现底层 | JVM 字节码 + `ObjectMonitor` | AQS 独占模式 | AQS（高 16 位读、低 16 位写） | 独立 CLH 变体 + 乐观读戳记 |
| 加解锁方式 | 自动加锁、异常自动解锁 | 手动 `lock()` + `finally` 中 `unlock()` | 分别拿 `readLock` / `writeLock` | 带 `stamp` 戳记手动解锁 |
| 高级控制能力 | 不支持中断、超时、非阻塞尝试 | 支持 `tryLock`、超时、`lockInterruptibly`、公平锁、多 `Condition` | 读读共享、读写/写写互斥 | **乐观读完全无锁**，吞吐极高 |
| 是否可重入 | 是 | 是 | 是（支持写锁降级读锁，**禁读升写**） | **不可重入**，不支持 `Condition` |
| 适用场景 | 90% 普通临界区同步，写法最简防漏锁 | 需要超时防死锁、响应中断、公平排队或多条件精准唤醒 | **读极多、写很少**的本地缓存 | 极致读多写少、短临界区纯内存读 |

**三个面试加分提醒**：
1. **`ReentrantLock` 使用铁律**：`lock.lock()` 必须写在 **`try` 块外面**！如果写在 `try` 里面，万一加锁前或加锁时抛了异常，进 `finally` 调 `unlock()` 会因为当前线程压根没拿到锁而抛出 `IllegalMonitorStateException`，反而把原本的业务异常给覆盖了。
2. **读写锁降级 vs 升级**：持有写锁时再去拿读锁，然后释放写锁，叫**锁降级**（允许，能确保刚改完的数据被自己稳定读到不被其他写线程插队）；反过来拿着读锁直接抢写锁叫**锁升级**，自己会等自己释放读锁，**直接死锁**！
3. **JDK 21 虚拟线程兼容性**：在 JDK 21 里，如果虚拟线程在 `synchronized` 同步块内执行网络/DB 阻塞 IO，会把底层的 OS 载体线程钉死（**Pinning**）拖垮并发度，官方建议这类重 IO 同步块优先改用 `ReentrantLock`（直到 JDK 24 JEP 491 才彻底消除 `synchronized` 钉死问题）。

### 乐观锁与悲观锁：高并发库存扣减对比

> 💡 **面试官：同样做防超卖扣库存，乐观锁和悲观锁各有什么适用边界？热点秒杀场景怎么选？**

- **悲观锁**（`synchronized`、`ReentrantLock`、MySQL `SELECT ... FOR UPDATE`）：先假设一定冲突，先占锁再干活。冲突激烈时结果稳，不会白做无用功；但吞吐上限低，长事务持锁容易把数据库连接池打满或引发死锁。
- **乐观锁**（CAS、数据库 `UPDATE stock SET count = count - 1, version = version + 1 WHERE id = ? AND count >= 1 AND version = ?`）：先假设不太会冲突，不阻塞读，更新瞬间比对版本或条件。低冲突时性能极佳；但在**超级热点秒杀（几千线程同时抢同一行库存）**下，99% 的请求都会版本冲突失败然后疯狂重试，反而把应用 CPU 和数据库打穿！

**工程选型收口**：低冲突业务（更新配置、普通表单）用乐观锁；中等冲突强一致资金类用悲观行锁/分布式锁；超高并发热点秒杀用 **Redis Lua 脚本原子预扣减（或把大库存拆分成多个分段子库存打散热点）+ MQ 异步削峰落库**，避免直接把并发撞在单行锁上。

---

## 08 并发经典题

面试官让你手撕并发题，核心考的不是背语法，而是四个工程素养：**共享状态抽象是否干净**、**是否用 `while` 防虚假唤醒**、**结束边界会不会让另一个线程永久挂死**、以及**`finally` 解锁是否严密**。

### 题 1：双线程交替打印奇偶数（0～100）

> 💡 **面试官：手写两个线程交替打印 0 到 100，一个打偶数、一个打奇数，要求线程打印完能正常退出，不能卡死。**

优先写最经典的 `synchronized + wait/notifyAll` 版本，简洁直观、无遗漏边界：

```java
public class AlternatePrint {
    private int count = 0;
    private final int max = 100;
    private final Object lock = new Object();

    public void print(int remainder) {
        while (true) {
            synchronized (lock) {
                // 关键：把 count <= max 放进 while，防止超界后错误进入 wait 永远卡死
                while (count <= max && count % 2 != remainder) {
                    try {
                        lock.wait();
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                        return;
                    }
                }
                if (count > max) {
                    lock.notifyAll(); // 退出前顺手唤醒可能还在等的对方线程
                    return;
                }
                System.out.println(Thread.currentThread().getName() + " -> " + count++);
                lock.notifyAll();
            }
        }
    }

    public static void main(String[] args) {
        AlternatePrint demo = new AlternatePrint();
        new Thread(() -> demo.print(0), "Even-Thread").start();
        new Thread(() -> demo.print(1), "Odd-Thread").start();
    }
}
```

### 题 2：三线程精准交替打印 ABC（ReentrantLock + 多 Condition）

> 💡 **面试官：三个线程分别打印 A、B、C，要求严格按 `ABCABC...` 打印 10 轮，怎么避免 `notifyAll()` 引发的无效唤醒？**

用 `ReentrantLock` 配合 **3 个独立 `Condition`** 实现点对点精准接力唤醒，每次只叫醒下一个该干活的线程，彻底消灭惊群：

```java
import java.util.concurrent.locks.Condition;
import java.util.concurrent.locks.ReentrantLock;

public class PrintABC {
    private int state = 0; // 0->A, 1->B, 2->C
    private final int rounds = 10;
    private final ReentrantLock lock = new ReentrantLock();
    private final Condition condA = lock.newCondition();
    private final Condition condB = lock.newCondition();
    private final Condition condC = lock.newCondition();

    public void printLetter(String letter, int targetState, Condition self, Condition next) {
        for (int i = 0; i < rounds; i++) {
            lock.lock();
            try {
                while (state % 3 != targetState) {
                    self.await();
                }
                System.out.print(letter);
                state++;
                next.signal(); // 精准唤醒下一个接力线程
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return;
            } finally {
                lock.unlock();
            }
        }
    }

    public static void main(String[] args) {
        PrintABC printer = new PrintABC();
        new Thread(() -> printer.printLetter("A", 0, printer.condA, printer.condB)).start();
        new Thread(() -> printer.printLetter("B", 1, printer.condB, printer.condC)).start();
        new Thread(() -> printer.printLetter("C", 2, printer.condC, printer.condA)).start();
    }
}
```

> 🔎 **追问：除了 `Condition`，还有更简洁的接力写法吗？**

用 **`Semaphore`** 甚至能把代码缩到一半：给 `semA` 初始 1 个许可，`semB` 和 `semC` 初始 0 个许可；线程 A 每次 `semA.acquire()` → 打印 A → `semB.release()`，B 拿完放 C，C 拿完放 A，天然串行交接且不用手动维护状态变量。

### 题 3：手写有界阻塞队列（生产者-消费者模型）

> 💡 **面试官：不借助 `ArrayBlockingQueue`，请你用 `ReentrantLock + Condition` 手写一个线程安全的有界阻塞队列。**

面试现场把循环数组 + 双条件队列（`notFull` / `notEmpty`）写出来，逻辑清晰、和 JDK `ArrayBlockingQueue` 源码一脉相承：

```java
import java.util.concurrent.locks.Condition;
import java.util.concurrent.locks.ReentrantLock;

public class BoundedBlockingQueue<T> {
    private final Object[] items;
    private int putIndex = 0;
    private int takeIndex = 0;
    private int count = 0;

    private final ReentrantLock lock = new ReentrantLock();
    private final Condition notFull = lock.newCondition();
    private final Condition notEmpty = lock.newCondition();

    public BoundedBlockingQueue(int capacity) {
        if (capacity <= 0) throw new IllegalArgumentException("capacity must > 0");
        this.items = new Object[capacity];
    }

    public void put(T item) throws InterruptedException {
        lock.lock();
        try {
            while (count == items.length) {
                notFull.await(); // 队列已满，阻塞生产者
            }
            items[putIndex] = item;
            if (++putIndex == items.length) putIndex = 0;
            count++;
            notEmpty.signal(); // 精准唤醒一个等待中的消费者
        } finally {
            lock.unlock();
        }
    }

    @SuppressWarnings("unchecked")
    public T take() throws InterruptedException {
        lock.lock();
        try {
            while (count == 0) {
                notEmpty.await(); // 队列为空，阻塞消费者
            }
            T item = (T) items[takeIndex];
            items[takeIndex] = null; // 断开引用，防止内存泄漏
            if (++takeIndex == items.length) takeIndex = 0;
            count--;
            notFull.signal(); // 精准唤醒一个等待中的生产者
            return item;
        } finally {
            lock.unlock();
        }
    }
}
```

> 🔎 **追问：这里 `put` 和 `take` 共用了一把锁，JDK 的 `LinkedBlockingQueue` 是怎么把吞吐再往上提一截的？**

`LinkedBlockingQueue` 做了**读写双锁分离**：入队抢 `putLock`，出队抢 `takeLock`，元素总数改用 `AtomicInteger count` 维护。只要队列不空不满，生产者和消费者就能**完全并行互不阻塞**；只在队列从空变非空、或从满变未满的临界点才临时拿对方的锁触发一次跨锁唤醒（级联唤醒）。

### 题 4：手写最小死锁，以及线上排查与根治四法

> 💡 **面试官：手写一段必现的死锁代码。如果线上真发生了死锁，怎么最快排查？工程里怎么从根上打破死锁？**

```java
public class MinimalDeadlock {
    private static final Object LOCK_A = new Object();
    private static final Object LOCK_B = new Object();

    public static void main(String[] args) {
        new Thread(() -> {
            synchronized (LOCK_A) {
                sleepQuietly(100);
                synchronized (LOCK_B) {
                    System.out.println("T1 acquired both");
                }
            }
        }, "T1").start();

        new Thread(() -> {
            synchronized (LOCK_B) {
                sleepQuietly(100);
                synchronized (LOCK_A) {
                    System.out.println("T2 acquired both");
                }
            }
        }, "T2").start();
    }

    private static void sleepQuietly(long ms) {
        try { Thread.sleep(ms); } catch (InterruptedException ignored) { Thread.currentThread().interrupt(); }
    }
}
```

**线上秒级排查**：先 `jps` 拿进程 PID，再执行 `jstack <pid>`，输出最末尾会自动标出 **`Found 1 Java-level deadlock`**，把互相持锁等待的线程名、锁对象地址和代码行号全部列出来；如果装了 Arthas，直接敲 `thread -b` 一键抓出死锁元凶。

**从根源打破死锁的四个必要条件**：

| 死锁必要条件 | 工程打破思路 | 落地手段 |
| - | - | - |
| 互斥条件 | 取消锁互斥 | 换用无锁 CAS 原子类、`ThreadLocal` 线程封闭或不可变对象 |
| 占有且等待 | 一次性申请所有资源 | 统一资源管理器一次性原子锁定全部资源，拿不全直接回退 |
| 不可剥夺 | 拿不到新锁主动交出旧锁 | 用 `ReentrantLock.tryLock(timeout)`，超时拿不到第二把锁立刻 `unlock()` 第一把锁并随机退避重试 |
| **循环等待（工程最常用）** | **全局统一加锁顺序** | 例如转账锁两个账户，永远按 `min(fromId, toId)` 先锁小 ID、再锁大 ID（无业务 ID 时用 `System.identityHashCode()` 排序，哈希碰撞再补一把全局加时赛锁），彻底消灭环路 |

---

## 09 线程安全与JMM

JMM（Java Memory Model）是整张 JUC 知识网的顶层总纲：它解释了多线程 Bug 为什么必然发生，也划定了 `volatile`、`synchronized`、Lock 和 CAS 各自的发力边界。

### JMM 主内存与工作内存（别和 JVM 堆/栈搞混）

> 💡 **面试官：什么是 JMM？它里面说的主内存和工作内存，和 JVM 运行时数据区的堆、虚拟机栈是一回事吗？**

**绝对不是一回事，这是两个不同维度的概念**：
- **JVM 运行时数据区**（堆、方法区、虚拟机栈、程序计数器）描述的是 Java 进程内存的**真实存储分区**。
- **JMM（Java 内存模型）**是一套面向并发编程的**抽象通信规范**，用来屏蔽不同 CPU 硬件架构（x86、ARM）和操作系统的内存差异，定义多线程间共享变量什么时候必须可见、什么时候允许指令重排。

```mermaid
flowchart LR
    A["线程 A 工作内存（寄存器 / L1-L2 缓存副本）"] <-->|"read / load / store / write 同步"| M["主内存（所有线程共享变量）"]
    B["线程 B 工作内存（寄存器 / L1-L2 缓存副本）"] <-->|"read / load / store / write 同步"| M
```

如果非要找近似物理映射：
- **主内存**存放所有共享变量（实例字段、静态字段、数组元素），大致对应物理内存（RAM）及多核共享的 L3 缓存（JVM 里主要落在堆和方法区）。
- **工作内存**是每个线程私有的逻辑概念，保存该线程用到的共享变量副本，硬件上对应 **CPU 寄存器、L1/L2 高速缓存、Store Buffer** 以及栈帧局部变量。

JMM 规定：**线程对共享变量的一切读取和赋值都必须在自己工作内存中完成，不能直接读写主内存，更不能直接访问其他线程的工作内存**；线程间通信必须经过主内存同步。

### 线程安全三大特性（原子性、可见性、有序性）与实现手段

> 💡 **面试官：面试收尾时，怎么把线程安全问题的根因和 JUC 各种同步手段一网打尽地串起来讲？**

多线程所有诡异 Bug，归根结底全落在三个维度上：

| 并发三大特性 | 底层根因 | 典型翻车现场 | Java 对应解法 |
| - | - | - | - |
| **原子性（Atomicity）** | **CPU 时间片切换**把一条复合语句在半路打断 | `count++` 并发丢更新、先检查后写入超卖 | `synchronized`、`Lock`、CAS 原子类（`AtomicLong` / `LongAdder`） |
| **可见性（Visibility）** | **CPU 多级缓存与写缓冲**导致修改未及时刷出或缓存未失效 | 一个线程把停机标记改 `true`，另一个线程还在 `while(!flag)` 死循环 | `volatile`、`synchronized`、`Lock`、`final` 正确发布 |
| **有序性（Ordering）** | **编译器优化 + CPU 流水线乱序 + 内存重排** | DCL 单例未加 `volatile` 读到“半初始化对象” | `volatile`（内存屏障）、`synchronized`、`Lock`、`happens-before` |

在实际工程设计里，保障线程安全的优先级通常遵循一条黄金阶梯：**首选无状态或不可变对象**（如 `String`、`LocalDateTime`，天生绝对线程安全零开销） → **其次线程封闭**（栈局部变量、`ThreadLocal`） → **最后才对共享可变状态做同步控制**（按竞争强度选 `volatile`、CAS 原子类或锁）。

### happens-before 先行发生原则

> 💡 **面试官：你怎么理解 `happens-before` 原则？是不是字面意思“物理时间上先执行”？平时写代码最常用哪几条？**

先纠偏最常见的理解误区：**`A happens-before B` 并不要求 A 在物理时间上必须先于 B 执行！** 它的严格定义是：**操作 A 的执行结果，对操作 B 一定可见，且从逻辑顺序上看 A 排在 B 前面**。只要最终可见性结果完全等价，编译器和 CPU 依然可以放手重排做优化——这正是 JMM 在“程序员不用天天操心内存屏障”和“硬件跑满极致性能”之间签下的契约。

JMM 列了多条规则，面试里用大白话把最常用、最有杀伤力的 **5 条核心规则**讲活就够了：

1. **程序次序规则**：同一线程内部，按代码控制流写在前面的操作 happens-before 后面的操作（单线程放心写，as-if-serial 兜底）。
2. **监视器锁规则**：线程 A **解锁**同一把锁，happens-before 线程 B 随后**加锁**。意思是只要在 `synchronized` 或 `Lock` 临界区里改完数据并释放锁，下一个拿到同一把锁的线程能看到临界区里改过的**所有普通变量**（哪怕那些变量压根没加 `volatile`）。
3. **`volatile` 变量规则**：对一个 `volatile` 变量的**写**，happens-before 后续任意线程对它的**读**。
4. **线程启动与终止规则**：主线程调用 `t.start()` 之前改的所有共享变量，子线程启动后全部可见；子线程内做的所有修改，在主线程调用 `t.join()` 返回之后全部可见。
5. **传递性规则**：如果 `A happens-before B`，且 `B happens-before C`，那么 `A happens-before C`。

> 🔎 **追问：传递性规则在实际写并发代码里有什么妙用？**

最经典的用法叫**“搭便车（Piggybacking）”发布**！看下面这段代码，`data` 只是一个普通变量，并没有加 `volatile`：

```java
int data = 0;                   // 普通非 volatile 变量
volatile boolean ready = false; // volatile 信号变量

// 线程 A（写入方）
data = 42;          // (1)
ready = true;       // (2) volatile 写

// 线程 B（读取方）
if (ready) {        // (3) volatile 读到 true
    int val = data; // (4) 一定保证读到 42！
}
```

靠三条规则接力推导：
- 程序次序规则：`(1) happens-before (2)`，`(3) happens-before (4)`；
- `volatile` 规则：`(2) happens-before (3)`；
- 传递性推导：**`(1) happens-before (4)`**！

所以只要 `ready` 是 `volatile` 并且线程 B 读到了 `true`，前面所有普通变量的写入都会“搭便车”顺带全部对线程 B 变得安全可见——这正是很多无锁队列和对象安全发布的底层数学保证。

### 并发工具选型一句话收口

面试最后如果被问到“JUC 这么多工具怎么选”，可以用这五句话稳稳收尾：
- **单变量状态通知 / DCL 防重排**：`volatile`（轻量可见，不保复合原子）。
- **高并发单一计数 / 监控统计**：低竞争 `AtomicLong`，高竞争 `LongAdder`（分段 + 防伪共享）。
- **线程隔离上下文传递**：`ThreadLocal` + `try-finally` 必 `remove()`，跨线程池上 `TTL` 或 `TaskDecorator`。
- **常规临界区互斥**：优先 `synchronized`；需要超时、可中断、公平锁、多 `Condition` 或虚拟线程重 IO 临界区上 `ReentrantLock`；极度读多写少选读写锁 / `StampedLock`。
- **异步任务编排与并发控制**：手动构建有界 `ThreadPoolExecutor` + 父子线程池隔离，按协作形态选 `CountDownLatch` / `CyclicBarrier` / `Semaphore`。
