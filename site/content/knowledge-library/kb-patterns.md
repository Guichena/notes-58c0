# 设计模式

> Java 后端面试高频设计模式深度讲义：围绕策略、单例、观察者、工厂、模板方法、代理与责任链 7 个最常考模式，从面试问答视角讲清底层原理、可手写代码、框架源码落点与线上避坑取舍。

## 本篇包含

01. 策略模式
02. 单例模式
03. 观察者模式
04. 工厂模式与模板方法模式
05. 代理模式与责任链模式

## 01 策略模式

### 什么是策略模式

> 💡 **面试官：先聊聊策略模式吧，它到底解决了什么问题？和直接写 `if-else` 有什么本质区别？**

策略模式的核心思想其实很朴素：**把“同一件事的多种可替换做法”抽象成统一接口，每种做法独立成一个实现类，在运行时按条件路由执行。**

很多同学容易误解为“策略模式消灭了判断”，其实不是。判断依然存在，只是从“一长串不断膨胀的 `if-else` + 各个分支的业务代码全糊在一个大方法里”，变成了 **O(1) 的查表路由 + 彼此隔离的独立策略类**。

它带来的工程价值主要体现在三点：

1. **符合开闭原则**：后续新增一个业务分支（比如接入新支付渠道），只需要新增一个实现类，不需要去改原有主流程里已经稳定跑了很久的老代码，大幅降低改坏旧逻辑的风险。
2. **职责彻底隔离**：每个实现类只依赖自己需要的客户端或配置，不会出现一个 `PayService` 注入十几个外部依赖、文件膨胀到两三千行的情况。
3. **单元测试好写**：每个策略单独测自己的分支逻辑和边界条件，不需要为了测某一个渠道把整条大方法里的无关依赖全 Mock 一遍。

### 策略模式的典型场景

> 💡 **面试官：实际业务里哪些场景适合上策略模式？是不是只要看到 `if-else` 就该重构？**

典型的高适配场景都有一个共同特征——**“同一个业务动作，存在多种互斥且未来还会继续扩展的实现方案”**：

- **支付渠道路由**：支付宝、微信支付、银行卡、余额支付，统一动作都是“发起扣款 / 退款”，但底层协议和签名完全不同。
- **营销与计费规则**：满减、打折、立减、阶梯计价，统一动作都是“算出优惠金额”。
- **消息触达通道**：短信、邮件、App Push、企业微信通知，统一动作都是“发送消息”。
- **数据导出与文件解析**：CSV、Excel、PDF 导出，或者不同上游供应商的回调报文解析。

但工程里**千万不要教条化**。是否值得上策略模式，可以用一条很实用的判断线：

- **别过度封装**：如果只有 2 到 3 个稳定分支、每个分支三五行业务代码、未来半年也没扩展预期，直接写 `if-else` 或 `switch` 反而最直观，硬拆出一堆接口和类只会增加跳来跳去的阅读成本。
- **果断重构**：一旦分支数达到 3 个以上、每个分支逻辑复杂（依赖不同外部服务或超过十几行代码），而且产品明显还会不断加新渠道或新规则，就应该尽早收口成策略模式。

### Spring 自动装配 Map 路由完整写法

> 💡 **面试官：在 Spring Boot 里落地策略模式，怎么做到新增一个实现类时，路由层一行代码都不用改？能写一段核心代码吗？**

在 Spring 里，很多人最先想到的是给实现类标上 `@Component("ALIPAY")`，然后在路由类里直接注入 `Map<String, PayStrategy>`，利用 Spring 自动把 beanName 当成 key 装进 Map 的特性。

这招写手撕骨架非常简洁，但在正式工程里还有一个更稳妥的进阶写法：**让策略接口自己声明支持的枚举类型 `channel()`，路由类构造注入 `List<PayStrategy>`，启动时自动聚合成 `EnumMap`（或不可变 `Map`）**。

这样做比直接用字符串 beanName 当 key 多了三层保护：

1. **强类型防拼写事故**：用枚举替代魔法字符串，编译期就能发现拼错，不会等到上线才发现 `"alipay"` 和 `"ALIPAY"` 匹配不上。
2. **重复注册快速失败**：如果两个人不小心给同一个渠道写了两个实现类，启动构建 Map 时直接抛异常拦截，不会静默覆盖。
3. **路由层彻底消灭 `switch`**：以后接入新渠道，只需要加一个枚举值 + 一个 `@Component` 实现类，路由类一行代码不用动。

```java
public enum PayChannel {
    ALIPAY, WECHAT, BANK_CARD
}

public interface PayStrategy {
    PayChannel channel();
    PayResult pay(PayContext context);
}

@Component
public class AlipayStrategy implements PayStrategy {
    @Override
    public PayChannel channel() {
        return PayChannel.ALIPAY;
    }

    @Override
    public PayResult pay(PayContext context) {
        String authCode = context.requireExt("authCode");
        // 调用支付宝扣款网关
        return PayResult.success("ALIPAY-" + context.getOrderId());
    }
}

@Component
public class WechatPayStrategy implements PayStrategy {
    @Override
    public PayChannel channel() {
        return PayChannel.WECHAT;
    }

    @Override
    public PayResult pay(PayContext context) {
        String openId = context.requireExt("openId");
        // 调用微信统一下单接口
        return PayResult.success("WECHAT-" + context.getOrderId());
    }
}

@Service
public class PayStrategyRouter {
    private final Map<PayChannel, PayStrategy> strategyMap;

    public PayStrategyRouter(List<PayStrategy> strategies) {
        EnumMap<PayChannel, PayStrategy> map = new EnumMap<>(PayChannel.class);
        for (PayStrategy strategy : strategies) {
            PayStrategy previous = map.put(strategy.channel(), strategy);
            if (previous != null) {
                throw new IllegalStateException("重复注册支付策略: " + strategy.channel());
            }
        }
        this.strategyMap = Collections.unmodifiableMap(map);
    }

    public PayResult routeAndPay(PayContext context) {
        PayStrategy strategy = strategyMap.get(context.getChannel());
        if (strategy == null) {
            throw new IllegalArgumentException("不支持的支付渠道: " + context.getChannel());
        }
        return strategy.pay(context);
    }
}
```

### 不同策略需要不同入参时怎么设计上下文对象

> 💡 **面试官：上面接口签名很整齐，但真实业务里支付宝要 `authCode`，微信要 `openId`，银行卡要卡号和有效期。不同策略入参不一样，怎么统一设计？**

这是策略模式从“Demo 级”走向“生产级”最常遇到的痛点。绝对不能为了迁就某个渠道，把接口签名改成十几个参数（大部分调用方全传 `null`），也不能在接口里堆一堆重载方法。工程上通常有三种渐进解法：

1. **核心强类型字段 + 扩展载荷的统一 `Context`（最常用）**：
   把所有渠道共享的核心字段（如 `orderId`、`userId`、`amountFen`、`channel`）定义成强类型属性，把各渠道特有的长尾参数收进扩展容器或渠道专属子对象中，并由各个策略在入口处自行校验必填项。同时，上游查好的订单实体也可以塞进上下文一并透传，避免每个策略内部再重复查一次库。
2. **基类 DTO + 强类型子类（参数差异极大时）**：
   如果各渠道的入参字段非常多、结构完全不同，用 `Map<String, Object>` 会丢掉类型安全，维护者根本不知道里面有哪些 key。这时可以让各渠道定义自己的 `AlipayPayload`、`BankCardPayload`，在上下文里挂一个强类型载荷对象（或通过泛型策略接口 `PayStrategy<T extends BasePayReq>` 约束），在进入策略前完成转换和 Bean Validation 校验。
3. **按需加载的只读上下文**：
   不要把 `Context` 当成“垃圾桶”，既往里塞入参又随便改里面的中间结果。尽量保持入参字段不可变，把可变计算结果放进独立的返回值或结果对象里，排查问题会清爽很多。

```java
public class PayContext {
    private final String orderId;
    private final Long userId;
    private final long amountFen;
    private final PayChannel channel;
    private final Map<String, String> extParams;

    public PayContext(String orderId, Long userId, long amountFen,
                      PayChannel channel, Map<String, String> extParams) {
        this.orderId = orderId;
        this.userId = userId;
        this.amountFen = amountFen;
        this.channel = channel;
        this.extParams = extParams == null ? Map.of() : Map.copyOf(extParams);
    }

    public String requireExt(String key) {
        String value = extParams.get(key);
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException("渠道 " + channel + " 缺少必填参数: " + key);
        }
        return value;
    }

    public String getOrderId() { return orderId; }
    public Long getUserId() { return userId; }
    public long getAmountFen() { return amountFen; }
    public PayChannel getChannel() { return channel; }
}
```

### 策略 vs 工厂 vs 责任链深度对比

> 💡 **面试官：策略模式、工厂模式、责任链模式都常用来治理复杂分支，它们的核心边界怎么划分？真实系统里是怎么配合的？**

一句话先拎清核心分工：**工厂管“帮你造出哪个对象”，策略管“挑中哪套算法直接执行”，责任链管“把请求沿一条流水线挨个处理且可随时中断”。**

| 对比维度 | 工厂模式 | 策略模式 | 责任链模式 |
| --- | --- | --- | --- |
| 核心关注点 | 屏蔽复杂对象的创建与组装细节 | 隔离可互换的算法/业务分支 | 拆分多步串联处理，解耦调用顺序 |
| 单次请求执行数 | 创建并返回 1 个目标对象 | 路由并执行 **1 个** 互斥策略 | 依次流过 **多个** 节点 |
| 是否支持中途中断 | 不涉及 | 不涉及（单选执行） | 核心特性：任一节点可短路拦截 |
| 典型业务场景 | 创建不同协议客户端、数据源连接 | 支付渠道、优惠计算、路由算法 | 下单风控、参数校验、审批流、过滤器 |
| 经典源码实例 | `BeanFactory`、`SqlSessionFactory` | `Comparator`、`ResourceLoader`、线程池 `RejectedExecutionHandler` | Servlet `FilterChain`、Netty `ChannelPipeline`、Spring MVC `HandlerInterceptor` |

在真实业务系统里，这三个模式很少孤立使用，往往是**组合打一套拳**：

- **工厂/注册表 + 策略**：先通过 `PayStrategyRouter`（本质是注册表工厂）按渠道拿到对应策略，再调用策略执行具体逻辑。
- **策略 + 模板方法**：在策略接口和具体实现类之间加一层 `AbstractPayStrategy`，把“参数预检、防重幂等、落支付流水、异常埋点”收口成统一模板骨架，子类只专心写渠道网关调用。
- **责任链 + 策略**：用户发起支付时，先过一条风控责任链（依次查黑名单、频控、单笔限额），全部放行后再路由到具体的支付策略执行扣款。

### 策略模式高频深挖追问

> 🔎 **追问 1：Spring 里的策略 Bean 默认都是单例，开发时最容易踩什么线程安全坑？**

最常见的线上事故，就是把**请求级数据**（比如当前 `orderId`、当前用户信息、临时优惠金额）写成了策略类的**成员变量**。因为 Spring 容器里每个策略 Bean 全局只有一份实例，高并发下线程 A 刚把自己的订单号写进成员变量，线程 B 就进来把它覆盖了，轻则日志串单，重则把张三的钱扣到李四头上。

铁律只有一条：**Spring 管理的策略 Bean 必须保持无状态（Stateless）**。所有和单次请求有关的数据一律通过方法参数（如 `PayContext`）和栈上局部变量传递；如果链路特别深确实要隐式透传上下文（如 `traceId`），也只能用 `ThreadLocal`，并且必须在最外层 `finally` 里确保 `remove()` 防止线程池复用导致内存泄漏和串数据。

> 🔎 **追问 2：如果业务分支出现多维度组合（比如“支付渠道 × 优惠方式 × 会员等级”），全用策略模式会不会导致类爆炸？**

一定会。如果 4 种支付渠道 × 5 种优惠活动 × 3 个会员等级硬凑成单层策略，就会凭空冒出 60 个实现类，比写 `if-else` 还难维护。

正确的解法是**把正交维度拆开分层，把乘法降成加法**：
- 第一层走“会员权益 / 优惠计算”，算清最终应付金额（如果是多种优惠叠加，甚至用责任链或流水线顺序抵扣，而不是互斥策略）。
- 第二层再把算好的金额交给“支付渠道策略”去扣款。
这样类数量就从 60 个降成了 4 + 5 + 3 = 12 个。如果营销规则高频变动（比如运营每周都要配新组合），那就不要靠发版加 Java 类了，直接升级为“配置表 + 规则引擎 / 表达式解析”。

> 🔎 **追问 3：线上如果收到未注册的策略类型，或者需要支持灰度切流和兜底策略，路由层该怎么设计？**

关键是按业务容错级别区分“快速失败”还是“兜底降级”：
- **资金或强一致场景（如支付、扣库存）**：路由不到策略必须 Fail-Fast，直接抛明确的业务异常并触发告警，绝对不能静默兜底走错渠道。
- **非核心容错场景（如推荐排序、展示文案、通知渠道）**：可以专门注册一个 `DefaultFallbackStrategy`，路由层用 `strategyMap.getOrDefault(type, fallbackStrategy)` 优雅兜底。
- **动态灰度切流**：策略实现本身保持稳定，把“哪类用户 / 多少比例流量路由到哪个策略 key”的映射放进配置中心（如 Nacos、Apollo），运行时只热更新路由映射，不需要重启发版。

---

## 02 单例模式

### 什么是单例模式

> 💡 **面试官：聊聊单例模式吧，它的核心目标是什么？哪些对象适合做成单例？**

单例模式的目标非常明确：**保证一个类在当前作用范围（通常是单个 JVM 或单个容器）内只创建一个实例，并对外提供全局统一的访问入口。**

它的核心价值有两个：
1. **省资源**：像数据库连接池、线程池管理器、RPC 客户端、本地缓存容器这类创建和销毁成本很高的对象，如果每次请求都 `new` 一个，内存和连接很快就会被打爆。
2. **管共享状态**：像全局配置对象、统一发号器、全局指标注册表，需要所有业务模块读写同一份受控实例。

### 常见实现方式

> 💡 **面试官：单例有哪些常见实现方式？各自优缺点是什么，工程里你更推荐哪一种？**

Java 里最常被拿来对比的一共有五种实现方式：

| 实现方式 | 是否懒加载 | 线程安全 | 防反射 / 反序列化 | 核心特点与评价 |
| --- | --- | --- | --- | --- |
| 饿汉式 | 否（类加载即创建） | 安全 | 不防 | 写法最简单，靠 JVM 类加载机制保安全；但如果对象很重且一直没用到会白占内存 |
| 懒汉式（方法加 `synchronized`） | 是 | 安全 | 不防 | 每次调用 `getInstance()` 都要加锁排队，高并发读场景吞吐很差，基本不推荐 |
| 双重检查锁（DCL） | 是 | 安全（须加 `volatile`） | 不防 | 只在首次初始化时加锁，兼顾懒加载与并发性能，面试考并发原理最高频 |
| 静态内部类（Holder） | 是 | 安全（类初始化锁） | 不防 | 零显式锁、写法简洁、天然懒加载，工程里非常推荐 |
| 枚举单例 | 否（首次引用初始化） | 安全 | **天然双防** | 写法最简，JVM 底层兜底唯一性，《Effective Java》首选；缺点是不能继承其他类 |

如果面试官问实际工程怎么选，可以直接给出明确结论：
- **平时纯 Java 代码里需要懒加载且写法干净**：首选**静态内部类**。
- **需要绝对唯一、连反射和反序列化都要防死**：首选**枚举单例**。
- **在 Spring 项目里**：绝大多数无状态组件直接交给 Spring 容器默认单例托管即可，没必要自己手写单例。

### 双重检查锁（DCL）与 volatile 防止半初始化逃逸

> 💡 **面试官：手写一个双重检查锁单例吧。然后讲清楚两个问题：为什么要做两次判空？如果把 `volatile` 去掉，到底会发生什么？**

先看标准写法：

```java
public class DoubleCheckedSingleton {
    // 必须加 volatile，禁止对象创建过程的指令重排并保证可见性
    private static volatile DoubleCheckedSingleton instance;

    private final Map<String, String> config;

    private DoubleCheckedSingleton() {
        // 模拟构造器中的字段初始化
        this.config = Map.of("env", "prod");
    }

    public static DoubleCheckedSingleton getInstance() {
        // 第一次判空：实例已创建后直接返回，避免每次都抢锁
        if (instance == null) {
            synchronized (DoubleCheckedSingleton.class) {
                // 第二次判空：防止多个线程同时通过外层判空后重复创建
                if (instance == null) {
                    instance = new DoubleCheckedSingleton();
                }
            }
        }
        return instance;
    }

    public String getConfig(String key) {
        return config.get(key);
    }
}
```

**第一，为什么要做两次 `if (instance == null)` 判空？**

- **外层判空是为了性能**：对象一旦初始化完毕，之后 99.99% 的调用走到外层判空直接就返回了，压根不进 `synchronized` 同步块，省掉了无谓的锁竞争开销。
- **内层判空是为了正确性**：系统刚启动时，如果线程 A 和线程 B 同时读到 `instance == null`，一起过了外层判断。A 先拿到锁完成 `new` 并释放锁；紧接着 B 拿到锁进入同步块——如果没有内层判空，B 就会直接再 `new` 一个新对象，单例当场被破坏。

**第二，为什么必须加 `volatile`？（半初始化对象逃逸的逐步推演）**

核心出在 `instance = new DoubleCheckedSingleton();` 这一行。在 Java 代码里它只有一行，但在 JVM 字节码和 CPU 指令层面，它实际上分成三个独立步骤：

1. **步骤 1（分配内存）**：在堆上为对象分配内存空间，此时字段全部先被清零为默认值（`config` 此时还是 `null`）。
2. **步骤 2（初始化对象）**：执行构造器 `<init>`，真正把成员变量赋值好（`this.config = Map.of(...)`）。
3. **步骤 3（建立引用）**：把堆内存地址赋给静态变量 `instance`（执行完这一步，`instance != null` 就成立了）。

问题在于，步骤 2 和步骤 3 在单线程视角下没有数据依赖关系，JIT 编译器和 CPU 为了优化执行效率，**允许把执行顺序重排成 `1 -> 3 -> 2`**。

一旦发生重排，高并发下就会出现“半初始化对象逃逸”：

1. **时刻 t1**：线程 A 拿到锁，执行了**步骤 1（分配内存）**和**步骤 3（把引用赋给 `instance`）**，还没来得及执行步骤 2（构造器初始化 `config`）。此时内存里已经有一个对象外壳，且 `instance != null`，但里面的 `config` 还是 `null`。
2. **时刻 t2**：线程 B 调用 `getInstance()`，执行到**锁外第一次判空** `if (instance == null)`。它发现 `instance` 已经不是 `null` 了，于是根本不进锁，直接把这个半成品对象返回给了业务调用方！
3. **时刻 t3**：线程 B 拿着这个对象调用 `getConfig("env")`，结果 `config` 是 `null`，直接爆出诡异的 `NullPointerException`。

加上 `volatile` 之后，JVM 会在写 `instance` 前后插入内存屏障（阻止步骤 2 的构造初始化被重排到步骤 3 的引用赋值之后），同时借助 happens-before 规则保证：只要线程 B 读到了非空的 `instance`，构造器里对所有字段的初始化结果对线程 B 都是完整可见的。

### 静态内部类为何天然懒加载且线程安全

> 💡 **面试官：静态内部类写法里一行 `synchronized` 和 `volatile` 都没写，它凭什么既能做到懒加载，又能保证多线程安全？**

先看代码骨架：

```java
public class HolderSingleton {
    private HolderSingleton() {}

    private static class Holder {
        private static final HolderSingleton INSTANCE = new HolderSingleton();
    }

    public static HolderSingleton getInstance() {
        return Holder.INSTANCE;
    }
}
```

它巧妙地把“延迟加载”和“线程安全”这两个难题，全部外包给了 **JVM 的类加载机制**：

1. **为什么天然懒加载**：当外部类 `HolderSingleton` 被加载时，JVM 并不会立刻去加载和初始化它的静态内部类 `Holder`。只有当业务代码**第一次真正调用 `getInstance()`**、访问静态字段 `Holder.INSTANCE` 时，才会触发 `Holder` 类的初始化并执行 `new HolderSingleton()`。如果程序全程没用到这个单例，对象根本不会被创建。
2. **为什么天然线程安全且无锁开销**：根据 Java 语言规范（JLS 12.4.2），JVM 在执行任何一个类的初始化方法 `<clinit>()`（包含静态变量赋值和静态代码块）时，都会在底层自动加一把**类初始化锁**，严格保证同一个类在同一类加载器下只被一个线程初始化一次，其他并发进来的线程会阻塞等待直到初始化彻底完成并可见。初始化完成后，后续所有调用读 `Holder.INSTANCE` 就是一次普通的静态引用读取，零锁竞争。

唯一的小遗憾是：静态内部类没法在第一次调用 `getInstance(param)` 时动态传入运行时参数。

### 枚举单例为何连反射和反序列化都破坏不了

> 💡 **面试官：都说枚举单例最牢不可破，它底层到底凭什么防住反射和反序列化？**

先看最简洁的枚举单例写法：

```java
public enum EnumSingleton {
    INSTANCE;

    public void doWork() {
        // 业务方法
    }
}
```

枚举并不是语法糖那么简单，它在 JDK 和 JVM 层面享受了两项“特权保护”：

1. **为什么反射破坏不了**：
   普通单例就算把构造器写成 `private`，调用方依然可以用 `constructor.setAccessible(true)` 再调 `newInstance()` 强行造出第二个对象。但 JDK 的 `Constructor.newInstance()` 源码里直接写死了硬拦截逻辑：一旦检查到目标类带有 `Modifier.ENUM` 标记，就会直接抛出 `IllegalArgumentException("Cannot reflectively create enum objects")`，压根不给反射实例化枚举的机会。
2. **为什么反序列化破坏不了**：
   普通类一旦实现 `Serializable`，在通过 `ObjectInputStream.readObject()` 反序列化时，底层会绕过构造器直接开辟新内存创建一个全新实例，导致 `s1 != s2`。而枚举对象序列化时，流里只写入了枚举类型和常量名称（比如 `"INSTANCE"`）；反序列化时 `ObjectInputStream.readEnum()` 不会新分配对象，而是直接调用 `Enum.valueOf(enumType, name)`，把 JVM 里原本就存在的那个常量引用查出来返回，所以反序列化前后拿到的永远是同一个对象。

需要注意的是，枚举也有两点局限：第一，它在类首次被引用时就完成初始化，不属于严格懒加载；第二，所有枚举都隐式继承 `java.lang.Enum`，因此不能再继承其他业务父类（但可以实现接口）。

### 单例破坏手段、防护与 Spring 容器级边界

> 🔎 **追问 1：如果不使用枚举，而是用 DCL 或静态内部类，别人用反射或反序列化攻击我的单例，怎么补救？**

可以做三层防御，但都要清楚各自的边界：
- **防反射**：在 `private` 构造器里加检查，一旦发现实例已经创建（或私有原子标志位已被置为 `true`）就直接抛 `IllegalStateException`。不过对于懒加载单例，如果攻击者在第一次 `getInstance()` 之前就先反射调用私有构造器，仅靠 `instance != null` 防不住，需要配一个私有静态 `AtomicBoolean` 标志位一起卡住（即便如此，极端情况下攻击者仍可通过反射改标志位，所以真正要防死反射还是靠枚举）。
- **防反序列化**：在单例类里加上 `private Object readResolve() { return getInstance(); }` 方法。`ObjectInputStream` 反序列化结束后会自动检查并调用 `readResolve()`，用它返回的原有单例替换掉刚反序列化出来的新对象（临时对象随后被 GC 回收）。
- **防克隆**：不实现 `Cloneable` 接口；如果父类实现了，重写 `clone()` 直接抛 `CloneNotSupportedException` 或返回当前单例。

> 🔎 **追问 2：单机 JVM 里，单例一定全局只有一个吗？Spring 的 `@Scope("singleton")` 和 GoF 单例是一回事吗？**

不是一回事，这是面试官用来区分“背八股”还是“懂工程”的经典追问：

1. **ClassLoader 边界**：在 JVM 里，唯一标识一个类的不是类名，而是**“类加载器 + 类全限定名”**。如果同一个 JVM 里存在多个自定义 `ClassLoader`（比如 Tomcat 多 Web 应用隔离、OSGi 插件热加载）同时加载了这个单例类，就会出现多份 `Class` 对象、多个静态实例。
2. **分布式集群边界**：Java 单例只在单个 JVM 进程内生效。微服务部署了 10 个实例，内存里就会有 10 份单例；跨进程的全局唯一（比如全局唯一任务调度、分布式发号）必须靠分布式锁、数据库唯一索引或注册中心选主来保证。
3. **Spring 单例 vs GoF 单例**：GoF 单例把唯一性写死在类代码里（私有构造器 + 静态字段），作用域是单个 ClassLoader；而 Spring 的 `singleton` Bean 构造器通常是 `public` 的，唯一性是由 **IoC 容器通过注册表维护的**（存放在 `DefaultSingletonBeanRegistry` 的 `singletonObjects` 这个 `ConcurrentHashMap` 里，key 是 beanName），作用域是**单个 `ApplicationContext` 容器**。在 Spring 里，你完全可以把同一个类配成两个不同名字的单例 Bean，容器并不限制类本身只能被 `new` 一次。

---

## 03 观察者模式

### 什么是观察者模式

> 💡 **面试官：说说观察者模式的核心思想，它主要解决什么工程痛点？**

观察者模式的核心思想是：**定义对象之间“一对多”的依赖关系——当主题对象（事件发布方）的状态发生变化时，自动广播通知所有订阅了它的观察者（监听方）。**

它解决的核心痛点是**主流程与衍生副流程之间的强耦合**。如果没有观察者模式，每当业务要求“订单支付成功后多干一件事”，你都得去改核心下单方法，注入越来越多的下游 Service：先加积分服务，再加优惠券服务，再加消息推送服务、风控审计服务……最后核心交易代码臃肿不堪，任何边缘模块变动都要动核心链路。

用了观察者模式之后，主流程只需要干完最核心的事，然后喊一嗓子“订单已支付（发布事件）”。后面谁对这件事感兴趣，自己写一个监听器订阅即可，主流程代码完全封闭。

### 项目里的典型应用

> 💡 **面试官：后端业务和常用框架里，观察者模式都落地在哪些地方？**

观察者模式在后端几乎随处可见：

- **业务链路解耦**：订单创建或支付成功后通知积分、优惠券、消息中心、审计日志；用户注册成功后触发初始化账户、发欢迎通知、送新人权益。
- **配置热更新**：Nacos、Apollo 等配置中心在配置变更时，回调通知客户端注册的 `Listener` 刷新本地内存配置。
- **框架内核机制**：Spring 的 `ApplicationEvent` 事件机制（如容器启动完成的 `ContextRefreshedEvent`）、Guava `EventBus`、Netty 的异步结果回调 `ChannelFutureListener`、ZooKeeper 的 Watcher 监听机制。

### Spring ApplicationEvent 实战写法

> 💡 **面试官：在 Spring Boot 里怎么规范地落地观察者模式？能写一下发布和监听的代码吗？**

从 Spring 4.2 开始，事件对象不再强制继承 `ApplicationEvent`，直接写一个**不可变的普通 POJO（或 Java `record`）**即可；发布方注入 `ApplicationEventPublisher` 调 `publishEvent()`；监听方只需要在方法上加 `@EventListener`（需要控制同步执行顺序时可以配合 `@Order`）。

```java
// 1. 定义不可变事件对象（建议带上核心 ID 和必要的只读快照）
public class OrderPaidEvent {
    private final String orderId;
    private final Long userId;
    private final long paidAmountFen;

    public OrderPaidEvent(String orderId, Long userId, long paidAmountFen) {
        this.orderId = orderId;
        this.userId = userId;
        this.paidAmountFen = paidAmountFen;
    }

    public String getOrderId() { return orderId; }
    public Long getUserId() { return userId; }
    public long getPaidAmountFen() { return paidAmountFen; }
}

// 2. 发布方：主流程只管核心写库 + 发布事件，不依赖积分和通知服务
@Service
public class OrderPayService {
    private final OrderRepository orderRepository;
    private final ApplicationEventPublisher eventPublisher;

    public OrderPayService(OrderRepository orderRepository,
                           ApplicationEventPublisher eventPublisher) {
        this.orderRepository = orderRepository;
        this.eventPublisher = eventPublisher;
    }

    @Transactional(rollbackFor = Exception.class)
    public void confirmPay(String orderId, Long userId, long amountFen) {
        orderRepository.markPaid(orderId, amountFen);
        eventPublisher.publishEvent(new OrderPaidEvent(orderId, userId, amountFen));
    }
}

// 3. 监听方：按需扩展，互不干扰
@Component
public class OrderPaidListeners {
    @Order(1)
    @EventListener
    public void handlePoints(OrderPaidEvent event) {
        // 根据支付金额累计用户积分
    }

    @Order(2)
    @EventListener
    public void handleAuditLog(OrderPaidEvent event) {
        // 记录订单支付审计日志
    }
}
```

### 同步执行的双陷阱：慢监听拖垮主链路与异常连坐回滚

> 💡 **面试官：上面这样写看起来非常干净，但如果直接上线，Spring Event 默认机制其实藏着两个很大的坑，你知道是什么吗？**

Spring Event 最大的隐蔽点在于：**它的默认事件广播器 `SimpleApplicationEventMulticaster` 是纯同步执行的！** 调用 `publishEvent()` 时，底层就是在**当前业务线程里用循环挨个调用所有匹配监听器**，根本不会帮你自动开线程。这在生产环境里直接带来两个高频故障：

1. **陷阱一：慢监听拖垮主链路**
   假设发短信或发邮件的监听器调第三方接口超时卡了 3 秒，用户调用“确认支付”的接口响应时间（RT）就会白白多出 3 秒。高峰期只要第三方抖动，大量请求卡死在监听器里，很快就把 Tomcat 线程池和数据库连接池拖垮，一个边缘通知把核心交易拖下水。
2. **陷阱二：异常连坐导致主事务回滚**
   因为同步监听器和发布方跑在**同一个线程、同一个 Spring 数据库事务**里，如果发通知或写埋点的监听器抛了一个没捕获的 `RuntimeException`，这个异常会直接沿着调用栈抛回 `confirmPay()`，Spring 的事务切面捕获到异常后，会把本来已经扣款落库的核心订单状态整笔回滚！

**工程避坑做法：**

- 如果某个监听器和主业务必须**强一致同库提交**，保持同步没问题；但如果它只是**非核心逻辑**，在同步模式下一定要在监听方法内 `try-catch` 兜底（打告警日志或记补偿表），绝不允许非核心异常穿透回滚主事务。
- 对于发短信、推送、写审计、调外部服务这类**耗时且非强一致的监听逻辑**，应该加上 `@Async("eventTaskExecutor")` 切到**自定义有界线程池**异步执行（注意：千万别用 Spring 默认的 `SimpleAsyncTaskExecutor`，它每次任务都新建线程不复用，高并发会直接把内存和线程数打爆），并配好 `AsyncUncaughtExceptionHandler` 接住异步线程里的未捕获异常。

### 事务未提交就发事件的坑与 TransactionalEventListener 解法

> 💡 **面试官：好，那我给监听器加上 `@Async` 放到自定义线程池里异步跑，是不是就万事大吉了？线上为什么经常出现“监听器里查不到刚插入的订单”？**

这是非常经典的并发与事务时序坑，咱们按时间线走一遍就能立刻看清：

1. `confirmPay()` 方法加了 `@Transactional`，开启了数据库事务。
2. 方法里执行 `orderRepository.markPaid(orderId)`，此时 MySQL 里的修改还处于**未提交状态**。
3. 紧接着方法调用 `eventPublisher.publishEvent(...)`，把事件扔给了 `@Async` 线程池。
4. 异步监听线程动作极快，在主线程还没来得及退出 `confirmPay()` 提交事务之前，就已经抢先执行 `SELECT status FROM t_order WHERE id = ?`。
5. 在 MySQL 的 `READ COMMITTED` 或 `REPEATABLE READ` 隔离级别下，别的数据库连接根本看不到未提交的数据！于是监听线程查到的还是旧状态，甚至新建订单场景下直接查出 `null`。更可怕的是，如果发布事件后面又抛了异常导致主事务回滚，异步线程却已经把“支付成功”的短信发给用户了。

**标准解法：使用 `@TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)`**

```java
@Component
public class AsyncOrderNotificationListener {

    @Async("eventTaskExecutor")
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void sendPaySuccessNotice(OrderPaidEvent event) {
        // 只有外层数据库事务真正 commit 成功后，才会触发到这里
        // 此时新线程再去查订单表，一定能看到已提交的最新状态
    }
}
```

它的底层原理是：Spring 会把事件先注册进当前线程的 `TransactionSynchronizationManager` 事务同步回调列表里，**按兵不动**；一直等到外层事务真正提交完成后，才去触发监听器；如果外层事务中途回滚了，事件会自动丢弃，彻底杜绝“事务回滚但通知已发出”的脏通知事故。

如果面试官继续深挖，这里还有**两个特别加分的二级细节**必须点出来：

1. **无事务环境不触发的坑**：`@TransactionalEventListener` 默认绑定在活跃事务上。如果调用链上压根没有开启 `@Transactional`，监听器默认**不会执行**！如果同一个发布方法可能在有事务和无事务两种路径下被调用，需要显式声明 `fallbackExecution = true`。
2. **`AFTER_COMMIT` 同步写库提交不了的坑**：如果监听器**没有加 `@Async`**，也就是在主线程里同步执行 `AFTER_COMMIT`，此时原事务已经提交但事务资源绑定还未彻底释放。如果你在监听方法里直接加普通的 `@Transactional`（默认传播级别 `REQUIRED`）去写数据库，写入操作很可能不会提交！正确做法是改用 `@Transactional(propagation = Propagation.REQUIRES_NEW)` 强制开启全新独立事务，或者配合 `@Async` 切到新线程再开事务。

### 观察者模式 vs MQ 发布订阅怎么选

> 💡 **面试官：Spring Event 这套观察者机制和 Kafka / RocketMQ 的发布订阅长得很像，实际做技术选型时，怎么决定用哪一个？**

两者的本质区别在于**进程内轻量解耦**还是**跨进程可靠消息流转**：

| 对比维度 | 进程内观察者（Spring Event） | 消息队列发布订阅（Kafka / RocketMQ） |
| --- | --- | --- |
| 作用范围 | 单个 JVM 进程内部模块解耦 | 跨进程、跨微服务、跨团队系统解耦 |
| 消息可靠性 | 存在内存里，进程崩溃或重启事件即丢失 | 磁盘持久化 + 副本冗余 + ACK + 重试 + 死信队列 |
| 削峰填谷能力 | 无（异步线程池队列满了也只能阻塞或丢弃） | 强（天然蓄水池，按消费者能力平滑拉取） |
| 事务一致性 | 可与主业务共享同一本地数据库事务 | 需配合本地消息表或事务消息实现最终一致 |
| 延迟与运维成本 | 微秒级，零外部中间件依赖 | 毫秒级，需要治理幂等消费、顺序与积压监控 |

工程里可以按三条简单原则拍板：
- **优先 Spring Event**：单体或同一微服务内部的模块解耦、逻辑轻量、允许进程异常宕机时极小概率丢失（如刷本地缓存、写非关键操作日志），或者需要和主业务在同一个数据库事务里强一致提交。
- **必须上 MQ**：跨微服务通知（订单通知库存、积分、履约）、核心业务消息绝对不能丢（涉及钱、账、履约）、或者流量波峰很高需要异步削峰和失败自动重试。

> 🔎 **追问 1：用 Spring Event 解耦后，如果监听器越挂越多，线上出问题怎么避免变成“找不到谁调了谁”的黑盒？**

工程治理做好四件事：第一，统一事件命名规范（如 `OrderPaidEvent`、`UserRegisteredEvent`）并收口放在独立的 `event` 包下，一眼看清系统有哪些领域事件；第二，事件对象保持不可变，禁止监听器去篡改事件里的字段污染下游；第三，自定义异步线程池必须透传链路追踪的 `traceId`（如 MDC 上下文），否则日志一进异步线程就断链；第四，事件触发链尽量保持单层广播，**严禁监听器里再套娃发事件形成循环触发**。

> 🔎 **追问 2：如果在 `@TransactionalEventListener(AFTER_COMMIT)` 里去发 MQ 消息，还是可能丢消息怎么办？**

这个点问得非常准。`AFTER_COMMIT` 只能保证“数据库事务提交前不发、回滚时不发”，但如果**数据库刚提交完、准备发 MQ 的那一毫秒应用突然宕机或网络闪断**，内存里的事件就丢了，下游永远收不到消息。所以对资金结算、订单履约这类“绝对不能丢”的核心场景，不能只靠内存级 `AFTER_COMMIT`，而要上**本地消息表（业务数据与待发消息在同一个本地数据库事务里一起落盘，再由定时任务或监听触发投递并支持幂等重试）**，或者使用 **RocketMQ 事务消息**。

---

## 04 工厂模式与模板方法模式

### 简单工厂、工厂方法与抽象工厂怎么一句话拎清

> 💡 **面试官：简单工厂、工厂方法、抽象工厂这三个概念面试经常被一起问，你怎么用最清楚的话把它们区分开？**

先用一句话把三者的边界钉死：

- **简单工厂**：一个工厂类包打天下，调用方传一个参数，工厂里靠 `if-else` 或 `Map` 决定 `new` 哪个具体产品（严格说不属于 GoF 23 种设计模式，但在业务代码里最常见；缺点是每加一种新产品通常要改工厂的分支判断）。
- **工厂方法**：不再一个工厂全包，而是**“一种产品配一个专属工厂子类”**，把实例化逻辑延迟到子类去决定。它只管**单一产品维度**，新增产品只需要加一个产品类 + 一个工厂类，完全符合开闭原则。
- **抽象工厂**：一个工厂接口负责生产**一整套相互配套的产品族**。比如切云厂商时，阿里云工厂一套造出 `AliOssClient` + `AliSmsClient`，腾讯云工厂一套造出 `TencentCosClient` + `TencentSmsClient`。切换整套厂商非常爽，但缺点是一旦要往产品族里新增一种全新组件（比如加一个 `PushClient`），所有工厂接口和子类都得跟着改。

| 模式 | 解决的核心问题 | 扩展新产品/新族的代价 | 典型场景 |
| --- | --- | --- | --- |
| 简单工厂 | 把散落各处的 `new` 和简单分支收进一处 | 加新产品需改工厂类（配合 Spring 自动注册可缓解） | 种类少且稳定的小对象创建 |
| 工厂方法 | 单一产品有多套复杂装配流程，需开闭扩展 | 加新产品只需新增类，零改动老代码 | MyBatis `SqlSessionFactory`、不同协议解析器创建 |
| 抽象工厂 | 保证一整套配套组件版本/厂商一致，支持整套切换 | 换整套产品族很容易；给族内加新产品类型代价大 | 多云基础设施适配、跨数据库方言组件套件 |

下面用一段精简骨架直接对照**工厂方法**与**抽象工厂**的结构差异：

```java
// ====== 1. 工厂方法：聚焦单一产品（如不同消息通道客户端） ======
public interface SmsClient {
    void send(String phone, String content);
}

public interface SmsClientFactory {
    SmsClient createClient();
}

public class AliSmsClientFactory implements SmsClientFactory {
    @Override
    public SmsClient createClient() {
        // 封装复杂的鉴权、连接池与重试配置装配
        return (phone, content) -> { /* 调用阿里云短信 */ };
    }
}

// ====== 2. 抽象工厂：一次造出一整套相互配套的产品族 ======
public interface StorageClient {
    void upload(String key, byte[] data);
}

public interface CloudInfraFactory {
    SmsClient createSmsClient();
    StorageClient createStorageClient();
}

public class AliCloudInfraFactory implements CloudInfraFactory {
    @Override
    public SmsClient createSmsClient() {
        return (phone, content) -> { /* 阿里云短信 */ };
    }

    @Override
    public StorageClient createStorageClient() {
        return (key, data) -> { /* 阿里云 OSS */ };
    }
}
```

### 模板方法模式：钉死流程骨架、开放钩子扩展

> 💡 **面试官：模板方法模式的核心套路是什么？实际写代码时怎么防止子类把主流程改乱？**

模板方法模式专治**“多个业务主流程骨架一模一样，只有中间一两步具体实现不同”**的重复代码病。

它的核心写法有三板斧：
1. **用 `final` 模板方法把主流程骨架钉死在抽象父类里**，保证执行顺序、鉴权、加锁、异常处理、资源关闭这些底线动作永远不会被子类绕过。
2. **把必须由子类定制的差异步骤抽成 `abstract` 方法**，交给各个具体子类去填空。
3. **把可选的微调步骤留成带默认实现的钩子方法（Hook）**（比如 `boolean needNotify()` 或默认空实现的 `afterExport()`），子类按需重写，不需要就不管。

这就是设计模式里常说的“好莱坞原则”——**“别来找我，我会调用你”**：流程控制权牢牢掌握在父类手里，子类只负责提供局部积木。

```java
public abstract class AbstractDataExportTemplate<T> {

    // 用 final 锁死主流程骨架，防止子类破坏统一规范
    public final ExportResult export(ExportContext ctx) {
        validate(ctx);
        List<T> rows = fetchData(ctx);
        byte[] fileBytes = formatBytes(rows);
        String fileUrl = uploadToStorage(ctx, fileBytes);
        if (needNotify(ctx)) {
            onExportFinished(ctx, fileUrl);
        }
        return ExportResult.ok(fileUrl, rows.size());
    }

    protected void validate(ExportContext ctx) {
        if (ctx.getOperatorId() == null) {
            throw new IllegalArgumentException("缺少操作人信息");
        }
    }

    // 可变步骤 1：各业务自己查数据
    protected abstract List<T> fetchData(ExportContext ctx);

    // 可变步骤 2：各业务自己决定转 Excel / CSV / PDF
    protected abstract byte[] formatBytes(List<T> rows);

    private String uploadToStorage(ExportContext ctx, byte[] data) {
        // 统一上传对象存储并打耗时监控
        return "https://files.example.com/" + ctx.getTaskId();
    }

    // 钩子方法：默认开启通知，子类可按需关闭或扩展
    protected boolean needNotify(ExportContext ctx) {
        return true;
    }

    protected void onExportFinished(ExportContext ctx, String fileUrl) {
        // 默认空实现，子类按需发站内信或回调
    }
}
```

### Spring、MyBatis 与 JUC 里的源码实例

> 💡 **面试官：能不能举几个 Spring、MyBatis 或 JDK / JUC 源码里真正用到工厂模式和模板方法的地方？**

面试时把模式落到主流框架源码上，说服力会瞬间拉满：

**工厂模式源码落点：**
- **Spring `BeanFactory`**：整个 IoC 容器的核心超级工厂，通过 `getBean()` 屏蔽了反射实例化、依赖注入、循环依赖三级缓存、AOP 代理包装等全套复杂过程。
- **Spring `FactoryBean`**：专门用来封装复杂对象创建的工厂接口（如 MyBatis 整合 Spring 的 `SqlSessionFactoryBean`），把配置文件扫描、插件装配全部收口在 `getObject()` 里。
- **MyBatis `SqlSessionFactory`**：典型的工厂方法，调用 `openSession()` 屏蔽数据源、事务管理器与执行器的组合细节，对外直接交付可用的 `SqlSession`。
- **JDK `Executors` / `Calendar.getInstance()`**：经典静态简单工厂，按预设参数组合快速创建不同配置的线程池或日历实例。

**模板方法源码落点：**
- **JUC `AQS`（`AbstractQueuedSynchronizer`）**：最教科书级的模板方法实现！父类把 `acquire()`、`release()` 等核心方法用 `final` 钉死，负责 CAS 失败后入 CLH 队列、自旋、park 阻塞和唤醒流转；而把“怎么算抢锁成功、怎么算释放成功”的 `tryAcquire()`、`tryRelease()` 留给子类重写。`ReentrantLock`、`Semaphore`、`CountDownLatch` 都是基于这套骨架长出来的。
- **Spring `AbstractApplicationContext.refresh()`**：IoC 容器启动的十几个固定阶段写成了统一模板骨架，把 `obtainFreshBeanFactory()`、`postProcessBeanFactory()`、`onRefresh()` 留成钩子给子类扩展——Spring Boot 正是重写了 `onRefresh()`，在容器刷新期间拉起了内嵌 Tomcat。
- **MyBatis `BaseExecutor`**：把一级缓存查询、延迟加载、事务提交等通用流程收口在父类，把真正执行 JDBC 语句的 `doQuery()`、`doUpdate()` 留给 `SimpleExecutor`、`ReuseExecutor`、`BatchExecutor` 各自实现。
- **Spring `JdbcTemplate` / `TransactionTemplate`**：把拿连接、开事务、异常转译、关闭资源固定成模板，但它更进了一步——用**回调接口（Callback / Lambda）替代了子类继承**，避免了业务开发每写一条 SQL 就得建一个子类的尴尬。

### 工厂与模板方法高频追问

> 🔎 **追问 1：模板方法靠继承实现，如果流程里的可变步骤很多，或者我想运行时动态换掉某一步，继承会不会太死板？**

确实会。继承是编译期就写死的强耦合关系，而且 Java 是单继承，业务类一旦继承了模板父类就占掉了唯一的继承名额。

所以现代 Java 工程里非常流行**“模板方法 + 回调 / 策略组合”**（Spring 的 `TransactionTemplate.execute(status -> ...)` 和 `JdbcTemplate.query(sql, rowMapper)` 就是典范）：外层依然由一个工具类把固定骨架钉死，但中间变化的那一步不再写成 `abstract` 方法让子类重写，而是直接把 Lambda 回调或策略接口传进去。这样既保留了“流程骨架统一收口”的好处，又践行了“组合优于继承”。

> 🔎 **追问 2：Spring 里 `BeanFactory` 和 `FactoryBean` 名字很像，怎么一口说清它们的区别？**

- **`BeanFactory` 是容器级工厂**：它是 Spring IoC 容器的顶层接口，负责管理容器里成百上千个 Bean 的注册、创建和依赖装配。
- **`FactoryBean` 是容器里的一个特殊 Bean**：它本身专门用来生产某一种装配过程特别复杂的对象（核心方法是 `getObject()`）。调用 `getBean("myFactory")` 时，Spring 返回的不是工厂自己，而是它 `getObject()` 造出来的**成品对象**；如果确实想拿到 `FactoryBean` 工厂实例本身，需要在名称前加 `&`（即 `getBean("&myFactory")`）。

> 🔎 **追问 3：模板方法如果不加 `final` 会有什么风险？子类就是想跳过某一步怎么办？**

如果不加 `final`，某个子类一旦不小心重写了主流程方法，就可能把父类的鉴权、幂等校验、资源释放或审计埋点绕过去，整个框架的公共底线就形同虚设了。正确做法是**主流程必须加 `final` 锁死**，如果业务确实允许某些场景跳过某一步（比如测试导出不用发通知），应该由父类主动暴露一个受控的布尔钩子方法（如 `protected boolean needNotify()`），把“哪里能改、怎么改”的主动权留在父类手里。

---

## 05 代理模式与责任链模式

### 静态代理、JDK 动态代理与 CGLIB 如何串起 Spring AOP

> 💡 **面试官：代理模式是 Spring AOP 的基石。静态代理、JDK 动态代理和 CGLIB 有什么区别？Spring AOP 底层是怎么把它们串起来的？**

代理模式的核心思想是：**在调用方和真实目标对象之间加一层“中介（代理对象）”，在不改动目标业务类一行代码的前提下，控制访问并织入日志、鉴权、事务、缓存、限流等横切逻辑。**

三种代理实现的核心对比如下：

| 对比维度 | 静态代理 | JDK 动态代理 | CGLIB 动态代理 |
| --- | --- | --- | --- |
| 代理类生成时机 | 编译期手写代码 | 运行时动态生成字节码 | 运行时通过 ASM 字节码生成目标类子类 |
| 对目标类的要求 | 需实现同一接口（或继承） | **必须实现接口** | 无需接口，但**不能是 `final` 类** |
| 无法增强的方法 | 无特殊限制 | 非接口方法无法代理 | `final` / `private` / `static` 方法无法重写增强 |
| 底层调用机制 | 直接方法调用 | 反射调 `Method.invoke()` | `FastClass` 按方法索引直接调用，避免高频反射 |
| 维护成本 | 接口一变代理全要改，类膨胀严重 | 低，一套 `InvocationHandler` 通吃所有接口 | 低，一套 `MethodInterceptor` 通吃切点类 |

这里有两个面试必考的底层原理：
- **为什么 JDK 动态代理只能代理接口？** 因为它在运行时动态生成的代理类，默认已经继承了 `java.lang.reflect.Proxy`。Java 是单继承语言，这个代理类没办法再去继承你的目标业务类，只能通过 `implements` 实现业务接口。
- **为什么 CGLIB 增强不了 `final` / `private` / `static` 方法？** 因为 CGLIB 的本质是动态生成一个继承自目标类的**子类**，通过重写方法插入拦截逻辑；而这三类方法在 Java 语法里都无法被子类重写。

面试时如果要手写一个极简动态代理骨架（比如接口耗时统计代理），写 JDK 动态代理最清爽：

```java
public interface OrderService {
    void createOrder(String orderId);
}

public class OrderServiceImpl implements OrderService {
    @Override
    public void createOrder(String orderId) {
        // 核心下单业务逻辑
    }
}

public class TimingInvocationHandler implements InvocationHandler {
    private final Object target;

    public TimingInvocationHandler(Object target) {
        this.target = target;
    }

    @Override
    public Object invoke(Object proxy, Method method, Object[] args) throws Throwable {
        long start = System.nanoTime();
        try {
            return method.invoke(target, args);
        } finally {
            long costMs = (System.nanoTime() - start) / 1_000_000;
            System.out.println(method.getName() + " cost=" + costMs + "ms");
        }
    }

    @SuppressWarnings("unchecked")
    public static <T> T wrap(T target, Class<T> iface) {
        return (T) Proxy.newProxyInstance(
                iface.getClassLoader(),
                new Class<?>[]{iface},
                new TimingInvocationHandler(target)
        );
    }
}
```

**Spring AOP 是怎么把动态代理串起来的？**

整条链路可以串成清晰的一句话：**Bean 初始化后置拦截 -> 匹配切点创建代理 -> 放进容器替换原始对象 -> 调用时走拦截器链。**

1. **切入时机**：每个 Bean 完成属性注入和初始化后，Spring 会回调 `BeanPostProcessor` 扩展点，负责 AOP 的核心处理器是 `AbstractAutoProxyCreator`。
2. **切点匹配与代理选型**：如果发现当前 Bean 命中了切面（比如标了 `@Transactional`、`@Cacheable` 或自定义 `@Aspect`），就交给 `DefaultAopProxyFactory` 决定造哪种代理：
   - 原生 Spring Framework 默认：目标类实现了接口就走 JDK 动态代理，没实现接口就走 CGLIB。
   - **Spring Boot 2.x 及以后**：默认把 `spring.aop.proxy-target-class` 设为 `true`，优先统一走 CGLIB（避免业务代码直接按具体实现类注入 Bean 时，因为 JDK 代理只实现了接口而抛类型注入异常）。
3. **透明替换与链式增强**：放进 Spring 单例池里的其实是这层代理对象。当外部调用代理方法时，Spring 会把命中该方法的所有通知（事务、日志、限流、自定义切面）封装成一条 `MethodInterceptor` 拦截器链，由 `ReflectiveMethodInvocation` 驱动逐层推进——这正好就用到了下面的责任链模式。

### 责任链模式落地风控校验链与随时中断机制

> 💡 **面试官：业务里下单前经常要做黑名单检查、频率限流、余额校验、风控打分，怎么用责任链模式落地？怎么做到任一节点不通过就立刻中断？**

责任链模式的核心思路是：**把一条长而脆弱的多步骤判断拆成一串独立处理器节点，请求按序流过每个节点；每个节点只干一件事，并且拥有“放行到下一站”或“当场拦截中断”的决策权。**

工程落地主要有两种风格：
- **传统链表式**：每个节点持有 `next` 引用，节点内部自己决定调不调 `next.handle()`。典型代表是 Servlet `FilterChain` 和 Netty `ChannelPipeline`，特别适合需要“请求进来前置处理 + 响应回去后置收尾”的双向洋葱模型。
- **Spring 集合编排式（业务开发最推荐）**：所有节点实现统一接口 `RiskHandler`，交给 Spring 注入成 `List<RiskHandler>` 并用 `@Order` 排好顺序，由一个编排器（`RiskCheckPipeline`）顺序循环调用。每个节点只负责返回 `CheckResult`（通过或拒绝），一旦返回拒绝，编排器立刻 `return` **短路中断**，后面的重型检查（如调外部征信或风控模型）直接跳过，省时又省钱。

集合编排式不仅代码极清爽、无须手维护 `next` 指针防成环，而且天然契合 Spring 单例无状态原则，非常适合面试现场手撕：

```java
public class CheckContext {
    private final String userId;
    private final long amountFen;
    private final String clientIp;

    public CheckContext(String userId, long amountFen, String clientIp) {
        this.userId = userId;
        this.amountFen = amountFen;
        this.clientIp = clientIp;
    }

    public String getUserId() { return userId; }
    public long getAmountFen() { return amountFen; }
    public String getClientIp() { return clientIp; }
}

public class CheckResult {
    private final boolean passed;
    private final String rejectCode;
    private final String rejectReason;

    private CheckResult(boolean passed, String rejectCode, String rejectReason) {
        this.passed = passed;
        this.rejectCode = rejectCode;
        this.rejectReason = rejectReason;
    }

    public static CheckResult pass() {
        return new CheckResult(true, null, null);
    }

    public static CheckResult reject(String code, String reason) {
        return new CheckResult(false, code, reason);
    }

    public boolean isPassed() { return passed; }
    public String getRejectCode() { return rejectCode; }
    public String getRejectReason() { return rejectReason; }
}

public interface RiskHandler {
    // 可选过滤条件：不需要参与当前请求检查的节点可直接跳过
    default boolean supports(CheckContext ctx) {
        return true;
    }

    CheckResult handle(CheckContext ctx);
}

@Order(1)
@Component
public class BlacklistHandler implements RiskHandler {
    @Override
    public CheckResult handle(CheckContext ctx) {
        boolean blocked = false; // 实际查询黑名单缓存或风控库
        return blocked ? CheckResult.reject("BLACKLIST", "命中黑名单") : CheckResult.pass();
    }
}

@Order(2)
@Component
public class AmountLimitHandler implements RiskHandler {
    @Override
    public CheckResult handle(CheckContext ctx) {
        if (ctx.getAmountFen() > 5_000_000L) {
            return CheckResult.reject("LIMIT_EXCEEDED", "超过单笔限额");
        }
        return CheckResult.pass();
    }
}

@Service
public class RiskCheckPipeline {
    private final List<RiskHandler> handlers;

    // Spring 会按 @Order 从小到大自动排好顺序注入
    public RiskCheckPipeline(List<RiskHandler> handlers) {
        this.handlers = List.copyOf(handlers);
    }

    public CheckResult execute(CheckContext ctx) {
        for (RiskHandler handler : handlers) {
            if (!handler.supports(ctx)) {
                continue;
            }
            CheckResult result = handler.handle(ctx);
            if (!result.isPassed()) {
                // 随时短路中断，不再执行后续高开销节点
                return result;
            }
        }
        return CheckResult.pass();
    }
}
```

在主流框架里，责任链也几乎是标配：
- **Servlet `FilterChain`**：请求一层层穿过鉴权、编码、日志过滤器到达 Servlet，响应再原路返回。
- **Spring MVC `HandlerInterceptor`**：多个拦截器的 `preHandle()` 按正序执行，任一返回 `false` 立即中断请求；放行后 `postHandle()` 和 `afterCompletion()` 按倒序收尾。
- **Netty `ChannelPipeline`**：把解码、心跳、业务处理、编码拆成 `ChannelHandler` 双向链，灵活插拔。
- **Spring AOP `ReflectiveMethodInvocation`**：把作用在同一个方法上的多个切面拦截器串成链递归推进。

### 代理与责任链高频追问

> 🔎 **追问 1：为什么在同一个 Service 类里，`methodA()` 直接调 `this.methodB()`，`methodB()` 上的 `@Transactional` 或 `@Cacheable` 会失效？怎么解？**

根本原因在于 **Spring AOP 是基于代理对象工作的**。当你从外部注入 `orderService` 调 `methodA()` 时，走的是代理对象；但进入 `methodA()` 内部后再调 `this.methodB()`，`this` 指向的是**原始目标对象本身**，完全绕开了代理层，切面里的开事务、查缓存逻辑压根没有执行机会。

工程上常见有三种解法（优先推荐第一种）：
1. **拆到另一个独立 Service Bean 里**（最干净）：把 `methodB()` 抽到独立协作类里注入调用，既彻底经过代理，又能顺手梳理职责边界。
2. **通过代理对象调用自己**：如果确实不宜拆类，可以开启 `@EnableAspectJAutoProxy(exposeProxy = true)` 后用 `((OrderService) AopContext.currentProxy()).methodB()` 拿到当前代理再调，或者通过 `@Lazy` / `ObjectProvider` 延迟获取自身代理 Bean。
3. **涉及编程式事务时**：局部精细控制事务边界，直接注入 `TransactionTemplate` 显式包裹代码块，比硬凑自调用代理更清晰可控。

> 🔎 **追问 2：代理模式和装饰器模式代码长得几乎一模一样，都是外层包一个目标对象，面试怎么区分？**

别只看类图，要从**设计意图**和**调用方视角**去区分：
- **代理模式（Proxy）**侧重**控制访问与透明增强**。调用方通常不知道、也不关心自己拿到的是代理还是真对象（比如 Spring 事务代理、MyBatis Mapper 接口代理、RPC 客户端代理），代理一般只包一层，替目标对象把关或织入系统级横切能力。
- **装饰器模式（Decorator）**侧重**动态叠加功能且支持多层自由组合**。调用方非常清楚自己在给对象一层层套装备，最经典的例子就是 Java IO 流：`new BufferedInputStream(new DataInputStream(new FileInputStream(file)))`，需要缓冲就套一层缓冲，需要数据读取就再套一层，想套几层由调用方运行时自由拼接。

> 🔎 **追问 3：责任链跑在线上，如果中间某个节点超时或者抛异常了，整条链路怎么设计兜底？**

核心是先给链上每个节点划分**故障策略等级**，绝不能一刀切：
- **强依赖安全红线（Fail-Close）**：像黑名单、账户冻结、余额不足、签名验签这类底线节点，一旦超时或异常，必须直接中断拒绝交易并触发告警——宁可误拦，绝不放过。
- **弱依赖辅助风控（Fail-Open）**：像第三方反欺诈评分、次要营销校验这类外部依赖节点，必须配严格的短超时时间；超时或异常时捕获降级放行，同时往上下文里打一个降级标记，供事后异步审计复核，避免第三方故障拖死自家下单主链路。
- **可观测性兜底**：编排器里统一记录每个节点的耗时和拦截码，上线后一旦发现转化率异常下跌，能立刻定位是哪一个节点误杀或者慢了；如果用的是手写链表式责任链，还要注意防止配置错误导致节点成环引发死循环。
