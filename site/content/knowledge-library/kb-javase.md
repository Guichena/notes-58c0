# JAVASE

> **面试导读**：这篇讲义和高频榜分工明确——高频榜帮你 2 分钟把主干答稳，这里专门把**源码级推导、底层内存模型、工程踩坑和面试官连续 3～4 轮深挖**彻底讲透。Java SE 面试的绝对火力集中在 **01 集合（`HashMap`、`ConcurrentHashMap`）**、**05 动态代理**、**06 String**、**09 IO 模型** 和 **10 JDK 21 虚拟线程**；其余章节帮你兜住基础连环追问，确保聊得深、接得住。

## 本篇包含

01. 集合
02. 反射
03. 深拷贝浅拷贝
04. 异常机制
05. 代理
06. String相关
07. 迭代器
08. 泛型
09. IO模型
10. JDK新特性

## 01 集合

### Java 集合框架全貌与选型思路

聊集合时，面试官最喜欢用一个开放题起手：“你在项目里平时都用哪些集合？各自怎么选型的？”

这道题本质上是在同时测你的**知识广度**和**控场能力**。最稳的答法分两步走：

1. **先画全景，几句话交代清楚体系与核心差异**：

> 📝 Java 集合框架主要分两条主线：**`Collection`** 接口和 **`Map`** 接口。`Collection` 下面有三个核心子接口：**`List`**（有序、可重复）、**`Set`**（去重、默认无序，但 `LinkedHashSet` 保插入顺序、`TreeSet` 有序）和 **`Queue`**（队列/双端队列）；`Map` 则专门存键值对映射。日常开发里，列表基本首选 `ArrayList`，队列和栈优先用 `ArrayDeque`，去重看 `HashSet`，键值对映射的核心则是 `HashMap`、`ConcurrentHashMap` 和需要按 Key 排序的 `TreeMap`。

2. **顺势把话题引向最有深度的 `HashMap` 和 `ConcurrentHashMap`**：

> 📝 在实际后端业务里，用得最多、也最容易踩性能或并发坑的是键值对容器。单线程场景下做接口数据聚合、字典表索引或状态码映射，我默认用 `HashMap`，如果能提前预估数据量，会按加载因子换算好初始容量避免中间反复扩容；一旦涉及多线程共享的本地配置缓存、内存统计表或并发注册中心，就会切到 `ConcurrentHashMap`，兼顾高并发吞吐和线程安全。

说完这两段，面试官八成会顺着你抛出的钩子追问 `HashMap` 底层、扩容优化或者 `ConcurrentHashMap` 并发控制——这样一来，整场集合面试的节奏就稳稳握在你自己手里了。

### ArrayList与LinkedList的区别

> 💡 **Q：`ArrayList` 和 `LinkedList` 有什么区别？实际项目里怎么选？**

> 📝 两者核心区别在**底层内存布局**和**访问代价**：
> - **底层结构**：`ArrayList` 底层是**动态数组**，元素在堆里是**连续存储**的；`LinkedList`（JDK 1.7 及以后）底层是**双向链表**，节点分散在堆内存各处，靠 `prev` 和 `next` 指针串联。
> - **查询性能**：`ArrayList` 实现了 `RandomAccess` 标记接口，支持通过下标直接算出内存地址随机访问，时间复杂度 **`O(1)`**；`LinkedList` 只能从头或尾顺着指针折半遍历寻找，时间复杂度 **`O(n)`**。
> - **增删性能**：`ArrayList` 尾插均摊 **`O(1)`**，但在头部或中间增删需要调用 `System.arraycopy` 整体挪动后续元素，复杂度 **`O(n)`**；`LinkedList` 在**已经拿到目标节点指针**的前提下，增删只需改前后引用，复杂度 **`O(1)`**。
> - **内存开销**：`ArrayList` 主要是末尾预留了一部分扩容空槽位；而 `LinkedList` 每个元素都要额外包一层 `Node` 对象（64 位开启指针压缩的 JVM 下，单个 `Node` 光对象头 12B 加 `item`/`prev`/`next` 三个引用就占 24B，还不算对齐填充），同等元素数量下内存占用往往比 `ArrayList` 大好几倍。

> 🔎 **追问1：为什么真实项目里 90% 以上都选 `ArrayList`，很少直接用 `LinkedList`？**

除了随机访问快，更深层的原因是**CPU 缓存局部性（Cache Line 友好）**。现代 CPU 读内存不是一个字节一个字节读，而是按**缓存行（通常 64 字节）**成块预取进 L1/L2 缓存的。`ArrayList` 数组内存连续，读第一个元素时后面一堆相邻元素已经顺带预取到高速缓存里了，遍历极快；而 `LinkedList` 节点散落在堆内存各个角落，每次跳指针都容易触发 **Cache Miss** 回主存拉数据。

甚至在真的需要“头尾频繁进出”的队列或栈场景里，JDK 官方也更推荐基于循环数组的 **`ArrayDeque`**，而不是 `LinkedList`。只有极少数“已经持有迭代器游标、要在中间频繁原地插删且几乎不做下标查询”的特殊场景，才需要考虑 `LinkedList`。

> 🔎 **追问2：你说 `LinkedList` 插入更快，那在列表中间循环插入 1000 万条数据，谁更快？**

这要分怎么插。如果是用普通 `for` 循环按 `list.add(i, val)` 往中间插，**`ArrayList` 往往反而更快**——因为 `LinkedList` 每次都要先 `O(n)` 遍历定位到第 `i` 个节点，总复杂度退化成 `O(n^2)`；而 `ArrayList` 虽然要搬移数组，但底层调用的是 JVM 内建指令（Intrinsic）优化的 `System.arraycopy`，属于整块连续内存拷贝，速度非常快。只有先拿到 **`ListIterator`** 游标、顺着游标连续执行 `iterator.add()` 时，`LinkedList` 才能真正兑现 `O(1)` 插入的优势。

> 🔎 **追问3：用 `ArrayList.subList()` 切分子列表有哪些隐藏大坑？**

面试官特别喜欢用这道题测你写没写过真实业务代码。`subList(fromIndex, toIndex)` 返回的**不是一个全新的 `ArrayList`**，而是内部类 `SubList`，它只是**指向原数组某一段区间的视图**。直接踩坑点有三个：

1. **强转崩溃**：把返回值强转成 `(ArrayList)` 会直接抛出 `ClassCastException`。
2. **父子相互影响与 `fail-fast`**：修改子列表元素会同步改到原列表；反过来，一旦对原列表做了增删导致 `modCount` 变化，再去读写子列表就会直接抛出 `ConcurrentModificationException`。
3. **隐性内存泄漏**：假如原列表有 10 万条大对象，你用 `subList(0, 5)` 截出 5 条长期缓存在内存里，因为 `SubList` 强引用着整个原 `ArrayList`，剩下的 99995 条数据全都没法被 GC 回收！想要完全隔离，必须显式拷贝：`new ArrayList<>(list.subList(0, 5))`。

> 🔎 **追问4：`ArrayList` 线程不安全，高并发下换 `CopyOnWriteArrayList` 就万事大吉了吗？**

绝对不能盲目替换。多线程下除了用 `Collections.synchronizedList`（全方法加对象锁，读写全互斥，吞吐低），更常用的是 **`CopyOnWriteArrayList`**，但必须把它的原理、适用边界和代价说清楚：

- **写时复制原理**：内部数组用 `volatile Object[] array` 修饰。**读操作完全不加锁**，直接读当前数组引用；**写操作（`add`/`set`/`remove`）加锁**，把整个旧数组 `Arrays.copyOf` 复制出一份新数组，在新数组上改完后，再把 `array` 引用原子切换成新数组。
- **适用场景**：典型的**读多写极少**场景，比如全局监听器列表、系统黑白名单、本地配置白名单。
- **两大硬代价（面试必答）**：
  1. **内存占用翻倍与 GC 压力**：每次写入哪怕只加 1 个元素，都要整份拷贝整个数组。如果列表里有几万条数据且频繁写入，堆内存会瞬间抖动，频繁触发 Young GC 甚至 Full GC。
  2. **弱一致性（读不到刚写的数据）**：读线程拿到的是旧数组引用快照，如果写线程正在复制或还没切换引用，读线程读到的是旧数据，因此不能用于强实时一致性场景。

### ArrayList的扩容机制

> 💡 **Q：`ArrayList` 底层是怎么扩容的？无参构造和传 `0` 构造有区别吗？**

> 📝 `ArrayList` 的扩容发生在添加元素前容量不足的时候，JDK 8 里的完整脉络分四步：
> 1. **懒加载初始化（注意两个空数组的细节）**：无参构造 `new ArrayList<>()` 初始指向的是 `DEFAULTCAPACITY_EMPTY_ELEMENTDATA`（空数组，真正零内存分配），直到第一次 `add` 才直接扩容到默认容量 **10**；而 `new ArrayList<>(0)` 指向的是另一个空数组 `EMPTY_ELEMENTDATA`，第一次 `add` 只会扩到 **1**，随后按 1 → 2 → 3 → 4 → 6 缓慢增长。
> 2. **触发条件**：每次 `add` 先计算所需最小容量 `minCapacity = size + 1`，一旦大于当前 `elementData.length` 就触发 `grow(minCapacity)`。
> 3. **1.5 倍增长策略**：核心源码是 `int newCapacity = oldCapacity + (oldCapacity >> 1);`（右移一位等价于除以 2，即 1.5 倍）。如果 1.5 倍还不够（比如批量 `addAll` 一次性加很多元素），就直接取 `minCapacity`；上限是 `Integer.MAX_VALUE - 8`（预留 8 字节给部分 JVM 存数组对象头元数据，真超了再尝试到 `Integer.MAX_VALUE`）。
> 4. **数据迁移**：调用 `Arrays.copyOf(elementData, newCapacity)`（底层是 `System.arraycopy`），在堆上申请一块新数组把老数据整块拷过去，旧数组等待 GC 回收。

> 🔎 **追问1：既然扩容要反复申请内存和拷贝数组，怎么优化？**

两点最直接的工程习惯：第一是**预估容量**，明确知道要装 1000 条数据时，直接写 `new ArrayList<>(1000)`，省去 10 → 15 → 22 → ... 十几次反复扩容和临时数组垃圾；第二是**批量追加用 `addAll`**，它会一次性把容量扩到位再整段拷贝，比循环里逐个 `add` 省得多。

> 🔎 **追问2：`ArrayList` 删除大量元素后会自动缩容吗？**

**不会**。无论是 `remove` 还是 `clear`，底层只是把元素槽位置成 `null`（断开引用方便 GC 回收对象）并减小 `size`，底层数组 `elementData.length` 并不会缩小。如果一个临时装过 10 万条数据的 `ArrayList` 清空后还要长期常驻内存，需要手动调用 `trimToSize()` 把数组裁剪回实际大小，或者直接释放整个列表重新创建。

### HashMap的底层原理（重要）

> 💡 **Q：把 `HashMap` 的底层结构、`put` 流程和关键设计讲透。**

> 📝 先把版本演进立住：**JDK 1.7** 底层是**数组 + 链表**，发生冲突用**头插法**；**JDK 1.8** 优化成了**数组 + 链表 + 红黑树**，改为**尾插法**，并且数组初始化改为**懒加载**（`new HashMap<>()` 时并不分配数组，直到第一次 `put` 才创建默认长度为 16 的数组）。

下面按 JDK 8 真实源码 **`putVal`** 的执行顺序一步步拆开讲，面试时顺着这 6 步讲下来，滴水不漏：

```java
// JDK 8 HashMap.putVal 核心主干（精简对照）
final V putVal(int hash, K key, V value, boolean onlyIfAbsent, boolean evict) {
    Node<K,V>[] tab; Node<K,V> p; int n, i;
    // 1. 懒加载：数组为空或长度为 0 时，先 resize() 初始化（默认容量 16，阈值 12）
    if ((tab = table) == null || (n = tab.length) == 0)
        n = (tab = resize()).length;
    // 2. 寻址定位：i = (n - 1) & hash；若该桶为空，直接新建 Node 放进去
    if ((p = tab[i = (n - 1) & hash]) == null)
        tab[i] = newNode(hash, key, value, null);
    else {
        Node<K,V> e; K k;
        // 3. 桶非空，先比对头节点：hash 相同且 key 相等（== 或 equals），直接命中
        if (p.hash == hash && ((k = p.key) == key || (key != null && key.equals(k))))
            e = p;
        // 4. 若头节点已经是红黑树节点，走红黑树插入逻辑
        else if (p instanceof TreeNode)
            e = ((TreeNode<K,V>)p).putTreeVal(this, tab, hash, key, value);
        // 5. 否则遍历普通链表
        else {
            for (int binCount = 0; ; ++binCount) {
                if ((e = p.next) == null) {
                    // 走到链表末尾还没找到同 key，采用尾插法挂新节点
                    p.next = newNode(hash, key, value, null);
                    // binCount 从 0 开始：走到 7 表示原链表已有 8 个节点，刚插上第 9 个
                    if (binCount >= TREEIFY_THRESHOLD - 1) // 8 - 1 = 7
                        treeifyBin(tab, hash); // 内部还会判断 tab.length < 64 时优先扩容
                    break;
                }
                if (e.hash == hash && ((k = e.key) == key || (key != null && key.equals(k))))
                    break;
                p = e;
            }
        }
        // 6. 如果命中了已存在的 key，覆盖旧 value 并直接返回（不触发 size++ 和扩容）
        if (e != null) {
            V oldValue = e.value;
            if (!onlyIfAbsent || oldValue == null)
                e.value = value;
            afterNodeAccess(e);
            return oldValue;
        }
    }
    ++modCount;
    // 7. 新增节点后若元素总数超过阈值（capacity * loadFactor），触发扩容
    if (++size > threshold)
        resize();
    afterNodeInsertion(evict); // 给 LinkedHashMap 预留的回调钩子（如 LRU 淘汰）
    return null;
}
```

这里有两个最容易被面试官抠细节的点，主动说出来特别加分：
- **比较 Key 为什么先比 `hash` 再比 `==` 最后才比 `equals`？** `hash` 和 `==` 是整型/地址级极速比较，能瞬间过滤掉绝大多数不同 Key，省去昂贵的 `equals` 字符串或对象逐字段比较。
- **树化触发的精确边界**：链表里**原本已经有 8 个节点，再插入第 9 个节点**时（源码中 `binCount == 7`）才会调用 `treeifyBin`；而且进了 `treeifyBin` 后并不是立刻变树，而是先检查 `tab.length < 64`——如果数组长度还不到 64，就只做 `resize()` 扩容把数据打散，不建红黑树。

> 🔎 **追问1：为什么 `HashMap` 计算哈希要写 `(h = key.hashCode()) ^ (h >>> 16)`？不直接用 `key.hashCode()` 行不行？**

这叫**扰动函数**，目的是把哈希值**高 16 位的特征混合进低 16 位**，大幅减少小容量下的哈希冲突。

看一个具体的二进制例子就彻底明白了。默认初始容量 `n = 16`，寻址掩码 `n - 1 = 15`，写成 32 位二进制只有最低 4 位是 `1`：

```text
掩码 (16 - 1 = 15):  0000 0000 0000 0000  0000 0000 0000 1111

Key1 原始 hashCode:  1111 1111 1111 1111  0000 0000 0000 0101
Key2 原始 hashCode:  0000 0000 0000 0000  0000 0000 0000 0101

--- 如果不做扰动，直接 hashCode & 15 ---
Key1 & 15 = 0101 (索引 5)
Key2 & 15 = 0101 (索引 5)   <-- 高 28 位完全没参与运算，直接撞车！

--- 加上扰动：h ^ (h >>> 16) ---
Key1:
  h        = 1111 1111 1111 1111  0000 0000 0000 0101
  h >>> 16 = 0000 0000 0000 0000  1111 1111 1111 1111
  异或结果  = 1111 1111 1111 1111  1111 1111 1111 1010  --> & 15 = 1010 (索引 10)

Key2:
  h        = 0000 0000 0000 0000  0000 0000 0000 0101
  h >>> 16 = 0000 0000 0000 0000  0000 0000 0000 0000
  异或结果  = 0000 0000 0000 0000  0000 0000 0000 0101  --> & 15 = 0101 (索引 5)
```

两个 Key 原本高 16 位截然不同、低 4 位碰巧撞车；做了 `h ^ (h >>> 16)` 之后，高位信息被揉进了低位，瞬间打散到索引 10 和索引 5。顺便提一句：这里用**异或（`^`）**而不是与（`&`，结果偏向 0）或或（`|`，结果偏向 1），是因为异或输出 0 和 1 的概率各占 50%，散列最均匀。

> 🔎 **追问2：HashMap 的扩容机制是怎么样的？为什么 JDK 1.8 扩容不用重新算哈希？（重要）**

`HashMap` 默认初始容量 **16**，默认加载因子 **0.75**，阈值 `threshold = 16 * 0.75 = 12`。当元素个数超过阈值，就会触发 `resize()`，容量**翻倍为原来的 2 倍**（`oldCap << 1`）。

**JDK 1.8 最巧妙的优化在于元素重分布**——不需要对每个节点重新算哈希，只需要检查 `e.hash & oldCap == 0` 这一位比特，就能直接决定它去哪。结合下面这张图一步步推导：

![HashMap 扩容前后定位对比图：扩容前容量为 16、掩码为 15（0000 1111），Key A 与 Key B 均落在 Index 5；扩容后容量变为 32、掩码变为 31（0001 1111），只需看新增高位 Bit 4，高位为 0 的 Key A 留在原索引 5，高位为 1 的 Key B 移到 5 + 16 = 21。](01_JAVASE_images/集合/SeftbcSn3oTtrAxcDNbcbAfGndf.png)

把图里的二进制变化拆开来看：

1. **扩容前（`oldCap = 16`）**：掩码 `oldCap - 1 = 15`，二进制是 `0000 1111`，只看哈希值的低 4 位（Bit 0～3）。图中 Key A（`...0 0101`）和 Key B（`...1 0101`）低 4 位完全相同，所以双双碰撞在 **Index 5**。
2. **扩容后（`newCap = 32`）**：新掩码 `newCap - 1 = 31`，二进制变成 `0001 1111`，比旧掩码**仅仅多看了左边 1 个高位比特（Bit 4）**。
3. **而 Bit 4 恰好就是 `oldCap = 16`（二进制 `0001 0000`）唯一为 1 的那一位**！所以源码只需执行一次极轻的位与判断 `e.hash & oldCap`：
   - **如果 `e.hash & oldCap == 0`（如 Key A）**：新增高位是 `0`，新索引依然是 `00101 = 5`，**原地不动**，挂进**低位链（`loHead / loTail`）**；
   - **如果 `e.hash & oldCap != 0`（如 Key B）**：新增高位是 `1`，新索引变成 `10101 = 5 + 16 = 21`，即 **`原索引 + oldCap`**，挂进**高位链（`hiHead / hiTail`）**。
4. 源码遍历旧桶链表时，用**尾插法**把节点分别串到低位链和高位链上（保持原有先后顺序），遍历完一次性把低位链放到 `newTab[j]`、高位链放到 `newTab[j + oldCap]`。

这一招一石二鸟：既省去了重新计算哈希和取模的开销，又把原来挤在同一个桶里的碰撞元素天然一分为二打散开。

> 🔎 **追问3：为什么 `HashMap` 的容量必须是 2 的幂？如果我 `new HashMap<>(10)` 会发生什么？**

容量强制为 2 的幂，核心就是支撑上面两个底层优化：
1. **极速位运算寻址**：只有当 `n` 是 2 的幂时，`n - 1` 的低位才全都是 `1`（如 `15 = 1111`、`31 = 11111`），此时 `hash & (n - 1)` 才在数学上严格等价于 `hash % n`，而 CPU 做按位与比做除法取模快一个数量级。
2. **扩容单比特拆链**：扩容翻倍后只需看 `hash & oldCap` 这 1 个新增高位，就能 O(1) 判定原地不动还是偏移 `+ oldCap`。

如果你传了一个非 2 的幂（比如 `new HashMap<>(10)`），构造器内部的 `tableSizeFor(cap)` 会通过 5 次无符号右移加按位或（`n |= n >>> 1/2/4/8/16`），把最高位 `1` 右边的所有位全填成 `1` 再加 `1`，自动向上取整成**大于等于入参的最小 2 的幂**（传 10 会变成 **16**，传 16 仍是 16）。

**工程避坑提醒**：如果业务已知要放 `N` 个键值对，不想中途触发扩容，**不要直接传 `new HashMap<>(N)`**，而是传 `(int) (N / 0.75f) + 1`（或直接用 JDK 19+ 提供的 `HashMap.newHashMap(N)` / Guava 的 `Maps.newHashMapWithExpectedSize(N)`）。举个例子：你要存 13 条数据，如果直接写 `new HashMap<>(13)`，实际容量是 16、阈值是 12，插到第 13 条时依然会白白扩容一次！

> 🔎 **追问4：为什么链表转红黑树阈值是 8、数组长度要 `>= 64`、退化阈值却是 6？**

这三个数字不是拍脑袋定的，JDK 源码头部注释里写得清清楚楚：

1. **为什么树化阈值选 8（泊松分布依据）？** 在哈希函数设计良好、加载因子为 0.75 的条件下，单桶链表长度 `k` 近似服从参数 `lambda = 0.5` 的**泊松分布**。当 `k = 8` 时，出现的概率已经降到了 **0.00000006**（千万分之六，不到亿分之一）。这意味着正常情况下链表几乎不可能长到 8；只有遇到极差哈希函数或者恶意哈希碰撞攻击时才会触发。红黑树节点 `TreeNode` 的内存体积大约是普通链表 `Node` 的 **2 倍**，选 8 既能让 99.99999% 的正常请求享受低内存的链表，又能在最坏情况下把查询复杂度兜底在 `O(log n)`。
2. **为什么数组长度 `< 64` 时优先扩容而不是树化？** 表还很小时（比如 16、32），某个桶挂了八九个元素大概率不是哈希差，而是“格子太少全挤一起了”。这时候把数组扩容翻倍、把元素重新拆散的收益，远比维护一棵复杂的红黑树划算。
3. **为什么退化阈值选 6 而不是 7 或 8？** 专门在 6 和 8 之间留出滞回缓冲区间。假如树化和退化都是 7 和 8，那么在临界点频繁插入 1 个、删除 1 个，桶就会在链表和红黑树之间来回剧烈抖动，白白消耗大量 CPU。

> 🔎 **追问5：为什么 JDK 1.7 并发扩容用头插法会成环死循环？JDK 1.8 改了尾插就线程安全了吗？**

**先推演 JDK 1.7 头插成环的全过程**（面试画出来直接满分）：

假设旧桶里原本有一条链表 `A -> B -> null`，现在线程 T1 和 T2 同时触发 `resize()`，且扩容后 A、B 依然落在同一个新桶。

1. **T1 刚起步就挂起**：T1 进入迁移循环，拿到当前节点 `e = A`、下一个节点 `next = B`，还没来得及挪动就被操作系统切走了。
2. **T2 一口气跑完扩容**：因为是**头插法**，T2 先插 A、再把 B 插到 A 前面，于是新桶链表**反序**成了 `B -> A -> null`——注意，此时堆内存中节点的引用已经被 T2 改成了 **`B.next = A`**、**`A.next = null`**。
3. **T1 醒来继续跑旧快照**：
   - 第 1 轮：T1 手里 `e = A`，把 `A` 头插进自己的新桶，新桶变为 `A -> null`，`e` 顺着局部变量推进到 `B`。
   - 第 2 轮：T1 处理 `e = B`，先读堆里的 `B.next`——此时已经被 T2 改成了 `A`！T1 把 `B` 头插到新桶头，新桶变成 `B -> A -> null`，然后 `e` 又推进回了 `A`。
   - 第 3 轮：T1 处理 `e = A`，再次把 `A` 头插到当前桶头 `B` 前面，执行 **`A.next = B`**！
4. **成环爆炸**：此时堆里 **`A.next = B` 且 `B.next = A`**，死环正式形成。之后只要有任何线程调用 `get` 查这个桶里一个不存在的 Key，链表遍历永远停不下来，CPU 瞬间打满 100%。

**再回答后半句：JDK 1.8 改用尾插法后，依然不是线程安全的！** 尾插法只是保持了扩容前后节点的相对顺序，消灭了“成环死循环”问题，但多线程并发写依然至少有三大数据事故：
- **空桶并发覆盖丢数据**：T1 和 T2 同时算到同一个空桶，同时判断 `tab[i] == null`，T1 刚写入，T2 直接覆写，T1 的数据凭空消失。
- **尾插并发覆盖丢数据**：两条线程同时遍历到同一个尾节点 `p`，都把自己的新节点写进 `p.next`，后写直接覆盖先写。
- **`++size` 非原子操作**：多线程同时自增丢失计数，导致 `size()` 不准，甚至错过正确扩容时机。

生产环境需要线程安全的 Map，记住三种方案的定位：
1. **`Hashtable`**：全方法加 `synchronized` 锁整张表，读写全互斥，属于历史遗留类，生产已基本淘汰。
2. **`Collections.synchronizedMap`**：给普通 `Map` 套一层代理，所有操作靠同一把对象锁串行化，同样并发度太低。
3. **`ConcurrentHashMap`**：高并发下的绝对首选，下面专门拆透它的底层实现。

### ConcurrentHashMap的实现原理

> 💡 **Q：`ConcurrentHashMap` 在 JDK 1.7 和 1.8 分别是怎么实现线程安全的？**

> 📝 它的核心设计思想就是**缩小锁粒度、尽量无锁化**，JDK 1.7 和 1.8 经历了彻底重写：
> - **JDK 1.7（分段锁 `Segment`）**：底层是 `Segment[]` 套 `HashEntry[]`，每个 `Segment` 继承自 `ReentrantLock`，相当于把一张大表切成默认 16 张小表。不同线程访问不同段互不阻塞，理论并发度默认 16。**局限性很明显**：`Segment` 数组一旦初始化就**不能扩容**（只能扩段内的 `HashEntry[]`），并发度上限被锁死；每次寻址要做两次哈希定位；而且 `Segment` 对象本身也很占内存。
> - **JDK 1.8（`CAS + synchronized` 锁单桶头节点）**：彻底抛弃 `Segment`，结构和 `HashMap 1.8` 一样是**数组 + 链表 + 红黑树**。并发控制直接下沉到每一个哈希桶：
>   1. **表未初始化**：通过 CAS 竞争修改控制变量 `sizeCtl = -1` 抢初始化权，没抢到的线程 `Thread.yield()` 让出 CPU 等待。
>   2. **目标桶为空**：直接通过 **CAS（`casTabAt`）无锁插入**，失败说明别的线程抢先写进去了，自旋重走循环。
>   3. **目标桶正在扩容（头节点 `hash == MOVED` 即 `-1`）**：当前写线程不干等，立刻调用 **`helpTransfer()` 帮着一起搬迁数据**，搬完再重新插。
>   4. **目标桶非空且未扩容**：用 **`synchronized (f)` 只锁住当前桶的头节点**，在锁内安全完成链表或红黑树写入。锁粒度从 16 个段细化到了几千上万个桶，吞吐量大幅跃升。

> 🔎 **追问1：为什么 JDK 1.8 放弃 `ReentrantLock` 改用 `synchronized`？`synchronized` 不是更重吗？**

这是非常高频的连环追问，答清三点直接稳拿高分：
1. **性能早已不输**：从 JDK 1.6 起，JVM 对 `synchronized` 做了偏向锁、轻量级锁、自适应自旋、锁粗化、锁消除等全套优化，在哈希桶这种低竞争、短临界区场景下，`synchronized` 性能完全不输 `ReentrantLock`，而且 JVM 后续升级（比如 JDK 24 解除虚拟线程钉死）它还能直接白嫖红利。
2. **极度节省内存**：在 1.8 里锁粒度降到了单个桶头节点。如果用 `ReentrantLock`，每个桶头都要继承或组合一个 AQS 锁对象，几万个桶带来的额外堆内存开销非常恐怖；而 `synchronized` 直接复用 Java 对象头里的 **Mark Word**，**零额外字段内存**。
3. **自动释放更安全**：JVM 层面保证代码块正常或异常退出时必定释放锁，不会像 `ReentrantLock` 那样漏写 `unlock()` 引发死锁。

> 🔎 **追问2：多线程是怎么协助扩容的？（`ForwardingNode` 转发机制）**

这是 `ConcurrentHashMap` 最精妙、也是最能区分背八股和真懂源码的点。大表扩容如果只靠一个线程搬几百万条数据，其他线程干等太慢了，JDK 1.8 设计了**多线程分片协作迁移**：

1. **领任务切片**：发起扩容的线程先建好 2 倍大的新数组 `nextTable`，然后根据 CPU 核数计算迁移步长 `stride`（最小 16），把旧数组拆成一块块区间。每个参与扩容的线程通过 CAS 递减 `transferIndex` 领一段桶区间，从后往前逐个桶迁移。
2. **逐桶锁迁移 + 留路标**：迁移某个旧桶时，先用 `synchronized` 锁住这个旧桶头，像 `HashMap` 一样按高低位拆成两条链表放到 `nextTable`；**搬完之后，在旧数组这个桶位放一个特殊节点 `ForwardingNode`（其 `hash` 固定为 `MOVED = -1`，内部持有 `nextTable` 引用）**。
3. **读写线程遇到路标怎么走**：
   - **写线程**碰到 `ForwardingNode`，立马知道正在扩容，不会傻等，主动调用 `helpTransfer()` 自己也领一段桶帮忙一起搬，人多力量大！
   - **读线程**碰到 `ForwardingNode`，`ForwardingNode.find()` 会自动把查询**透明转发到新数组 `nextTable`** 去找，**全程读操作零阻塞**！

> 🔎 **追问3：为什么 `ConcurrentHashMap` 的 Key 和 Value 坚决不能为 `null`？**

**核心原因是避免并发场景下的二义性（Ambiguity）**。假设你调用 `map.get(key)` 返回了 `null`：
- 在单线程 `HashMap` 里，你可以接着调一次 `map.containsKey(key)`，确认到底是“压根没这个键”，还是“键存在但值就是 `null`”。
- 但在多线程 `ConcurrentHashMap` 里，这两次调用之间不是原子的——可能刚执行完 `get`，另一条线程就把这个键删了或写进去了，你永远无法判断最初拿到的 `null` 到底是什么意思。

此外，源码底层也把 `null` 当作关键状态哨兵（例如桶位为 `null` 代表空桶可直接 CAS 插入），禁止 `null` 键和 `null` 值是 Doug Lea 为了并发契约严谨做出的硬性约束。

> 🔎 **追问4：为什么 `get()` 方法全程不加锁还能保证线程安全？**

靠的是 **`volatile` 可见性保障 + 不可变字段设计**：
1. 底层数组 `volatile Node<K,V>[] table` 用 `volatile` 修饰，扩容切换到新数组时对所有读线程立即可见。
2. `Node` 里的 `hash` 和 `key` 是 `final` 的，`val` 和 `next` 指针都用 **`volatile`** 修饰，同时读取桶头节点用的是 `Unsafe.getObjectVolatile`，确保写线程刚修改完值或挂上新节点，读线程立刻就能看到最新结果，不会读到半初始化的脏状态。
3. 扩容期间遇到已迁走的桶，靠 `ForwardingNode` 直接路由到新表查，全程无锁。需要注意：`get` 和迭代提供的是**弱一致性**，不保证遍历期间看到全局冻结快照。

> 🔎 **追问5：`size()` 是怎么统计元素个数的？高并发下为什么不用一个 `AtomicLong`？**

如果全表共用一个 `AtomicLong` 计数，高并发写时所有线程都会死磕这一个变量做 CAS，引发严重的自旋重试和 CPU 缓存行风暴。

JDK 1.8 借鉴了 **`LongAdder` 的分段计数思想**：内部维护一个基础计数 `volatile long baseCount` 和一个分段数组 `CounterCell[] counterCells`：
- **低竞争时**：直接 CAS 累加 `baseCount`。
- **高竞争 CAS 失败时**：按线程探针哈希值散列到不同的 `CounterCell` 槽位里各自累加，互不干扰。更细的是，`CounterCell` 类上标注了 **`@Contended`** 做缓存行填充（Padding），防止相邻两个槽位落在同一个 64 字节 CPU 缓存行里引发**伪共享（False Sharing）**。
- **读取总数时**：`size()`（或更推荐的 `mappingCount()`，返回 `long` 避免超 `int` 上限溢出）把 `baseCount` 和所有非空 `CounterCell.value` 累加起来返回。因为求和期间没锁全表，所以这是一个**并发近似值**。

#### 图解补充：集合体系与选型

```mermaid
flowchart TD
    A[Java 集合框架] --> B[Collection]
    A --> C[Map]
    B --> D[List]
    B --> E[Set]
    B --> F[Queue]
    D --> G[ArrayList]
    D --> H[LinkedList]
    E --> I[HashSet]
    E --> J[TreeSet]
    F --> N[ArrayDeque]
    C --> K[HashMap]
    C --> L[ConcurrentHashMap]
    C --> M[TreeMap]
```

| 结构 | 底层 | 查询 | 中间插入/删除 | 线程安全 | 典型场景 |
|---|---|---|---|---|---|
| `ArrayList` | 动态数组 | 快，`O(1)` | 慢，需数组搬迁 | 否 | 绝大多数业务列表 |
| `LinkedList` | 双向链表 | 慢，`O(n)` | 已知节点时 `O(1)` | 否 | 极少数持游标高频插删 |
| `ArrayDeque` | 循环数组 | 头尾 `O(1)` | 不支持随机中间插 | 否 | 栈、队列、双端队列首选 |
| `CopyOnWriteArrayList` | 写时复制数组 | 无锁 `O(1)` | 极慢，整份拷贝 | 是 | 读多写极少（配置/监听器） |
| `HashMap` | 数组+链表/红黑树 | 平均 `O(1)` | 平均 `O(1)` | 否 | 普通单线程 KV 映射 |
| `ConcurrentHashMap` | 数组+链表/红黑树 | 无锁平均 `O(1)` | 桶头锁并发写 | 是 | 高并发本地缓存、共享状态 |
| `TreeMap` | 红黑树 | `O(log n)` | `O(log n)` | 否 | 需要按 Key 范围查询或排序 |

#### 图解补充：HashMap put 与扩容

![](01_JAVASE_images/集合/N36NbReREoOt7lx9nHhcQh03nPc.svg)

#### 速记版

> 📝 集合面试按这条线收口：
> - 先分 `Collection` 和 `Map`，顺手点出队列优先 `ArrayDeque`
> - `List` 聊 `ArrayList vs LinkedList`（缓存局部性、`subList` 视图坑、`CopyOnWriteArrayList` 写时复制代价）
> - `Map` 讲透 `HashMap`（`putVal` 源码主干、扰动函数、2 的幂与高低位拆链、泊松分布 8/64/6、JDK 7 成环 vs JDK 8 丢数据）
> - 并发必收口 `ConcurrentHashMap`（`CAS + synchronized`、`ForwardingNode` 协助扩容、禁 `null` 二义性、无锁 `get`、`CounterCell` 计数）

## 02 反射

反射是 Java 具备运行时动态能力的关键，更是 **Spring、MyBatis、Jackson、JUnit 等几乎所有主流框架的底层基石**。面试官考反射，通常不会只让你背定义，而是会顺着追问类初始化时机、访问权限差异、为什么慢、框架怎么优化，以及 JDK 17/21 下的模块化限制。

### 什么是反射？它有什么用？

> 💡 **Q：什么是 Java 反射机制？你在项目或框架里见过哪些典型用法？**

> 📝 **反射的本质**是：在程序**运行期**，对于任意一个类都能动态获取它的全部结构信息（类名、父类、接口、注解、构造器、字段、方法），对于任意一个对象都能动态调用它的方法或读写属性。
>
> **底层核心**是 `java.lang.Class` 对象。JVM 加载一个 `.class` 文件时，会在堆中生成一个代表该类的唯一 `Class` 实例，把类里的字段、方法、构造器抽象成 `Field`、`Method`、`Constructor` 对象，代码只要拿到这个 `Class` 对象，就能在运行期动态操控它。
>
> **工程里的真实落点**：平时写常规业务很少直接手写反射，但底层框架无处不在——
> - **Spring IoC**：扫描 `@Component` 等注解，靠反射调构造器实例化 Bean，再反射注入 `@Autowired` 字段。
> - **MyBatis**：读取 Mapper 接口和数据库 `ResultSet`，按列名反射调用 setter 或写字段，把数据映射成 POJO。
> - **Jackson / Gson**：运行期读取对象字段与注解完成 JSON 序列化与反序列化。
> - **JUnit / RPC 框架**：扫描带 `@Test` 的方法自动执行，或根据请求里的方法名与参数类型在服务端动态定位并分发调用。

### 获取 Class 对象的几种方式

> 💡 **Q：获取 `Class` 对象有哪几种方式？它们触发类初始化的时机有什么区别？**

> 📝 工程里主要有 **4 种方式**，面试官最看重你能不能说清**是否会触发类的初始化（执行 `static {}` 静态代码块）**：
> 1. **`Class.forName("全类名")`**：最常用的动态加载方式，适合从配置文件或注解里读类名。它默认 `initialize = true`，**会立刻触发类初始化并执行静态代码块**！老式 JDBC 写 `Class.forName("com.mysql.cj.jdbc.Driver")` 正是借这个特性执行驱动类里的静态块完成自动注册。
> 2. **`类名.class`（类字面量）**：编译期就已知该类，常用于框架传参（比如 `JSON.parseObject(json, User.class)` 或 `clazz.getMethod("setName", String.class)`）。它只做加载，**不会立刻执行静态代码块**，直到真正主动使用该类时才初始化。
> 3. **`对象.getClass()`**：必须先有实例对象，说明类早已完成初始化；注意它返回的是**运行时真实子类**的 `Class` 对象，而不是变量声明的父类类型。
> 4. **`ClassLoader.loadClass("全类名")`**：直接调类加载器只把 `.class` 载入内存，**不执行链接和初始化**。Spring IoC 容器在扫描 Bean 定义实现懒加载时非常常用，避免启动阶段过早执行业务类的静态块。

| 获取方式 | 编译期是否需知类名 | 是否立刻触发静态代码块 | 典型场景 |
|---|---|---|---|
| `Class.forName("全类名")` | 否（动态字符串） | **是**（默认 `initialize=true`） | 读取配置动态加载、JDBC 驱动注册 |
| `类名.class` | 是 | **否**（懒初始化） | 传参定位类型（JSON 反序列化、方法签名） |
| `对象.getClass()` | 否（看实例） | 已初始化完成 | 运行期获取对象真实子类类型 |
| `ClassLoader.loadClass(...)` | 否 | **否**（仅加载不初始化） | Spring 扫描与懒加载 |

### 反射性能与场景：getMethod 差异、优化与模块化限制

> 💡 **Q：`getMethod` 和 `getDeclaredMethod` 有什么区别？反射为什么慢？框架是怎么优化的？**

> 📝 先分清这两组极容易混淆的 API（`Field` 和 `Constructor` 规则完全一致）：
> - **`getMethod` / `getMethods`**：只能获取 **`public`** 修饰的方法，但**包含从父类和接口继承来的 `public` 方法**（比如 `Object` 的 `toString`、`equals`）。
> - **`getDeclaredMethod` / `getDeclaredMethods`**：能获取**当前类自己声明的所有访问权限方法**（`public`、`protected`、包级私有、`private` 全都能拿到），但**不包含从父类继承的方法**。如果框架想拿父类的私有字段，必须沿着 `clazz.getSuperclass()` 一路往上递归查找。
> - 要操作私有字段或私有方法，调用前必须先执行 `setAccessible(true)`，关闭 Java 语言层的访问权限校验。

> 🔎 **追问1：反射调用为什么比直接写代码调用慢？框架怎么优化的？**

慢主要体现在四个层面：
1. **动态元数据查找**：每次调用 `getMethod` / `getDeclaredField` 都要扫描类元数据数组并逐一比对名称和参数类型。
2. **权限校验开销**：默认每次 `invoke` 都要做访问控制检查（除非显式 `setAccessible(true)`）。
3. **装箱与变长数组分配**：`Method.invoke(obj, Object... args)` 接收的是 `Object[]`，基本类型要自动装箱，参数列表还要打包成数组，高频调用下会持续产生临时堆垃圾。
4. **最核心——阻碍 JIT 编译器激进优化**：直接调用的热点方法，C2 编译器可以直接**方法内联（Inlining）**、消除虚方法分派甚至做逃逸分析；而反射调用目标在运行期才确定，JIT 很难做跨调用内联。（补充：JVM 自身也做了补救，JDK 8 里有 **Inflation 膨胀机制**，前 15 次走慢速 JNI 本地调用，超过阈值自动生成字节码 `MethodAccessor` 提速；JDK 18+ 进一步基于 `MethodHandle` 重写了反射底层实现）。

**主流框架的优化套路有三招**：
- **启动期一次性缓存元数据**：Spring、MyBatis、Jackson 都会把扫描解析出来的 `Class / Field / Method` 放进 `ConcurrentHashMap` 缓存起来，运行期只查缓存绝不重复 `getDeclaredMethod`。
- **提前关闭权限检查**：缓存下来的成员统一提前调一次 `setAccessible(true)`，既能访问私有成员，也能跳过后续每次调用的安全检查。
- **高频热点干脆绕开反射**：比如 CGLIB 用 `FastClass` 生成按索引分发的字节码，或者像 **MapStruct** 这样在**编译期（APT 注解处理器）**直接生成普通 `getter/setter` 拷贝代码，彻底零反射开销。

> 🔎 **追问2：升级到 JDK 17 / 21 后，反射遇到过什么坑吗？（模块化强封装）**

遇到过非常典型的 **`InaccessibleObjectException`**。JDK 9 引入模块系统（JPMS），从 JDK 16/17 起默认开启**强封装（Strong Encapsulation）**：如果老代码或老版本序列化框架试图用 `setAccessible(true)` 暴力反射访问 JDK 内部未通过 `opens` 导出的包（比如强改 `java.base/java.lang.String` 的底层数组，或访问 `sun.misc` 内部类），JVM 会直接抛异常拦截。

工程里的处理方式分两步：临时救急可以在启动脚本里精准放开对应模块，比如 `--add-opens java.base/java.lang=ALL-UNNAMED`；长期治本则是升级框架版本，改用标准公开 API 或 `VarHandle` / `MethodHandle` 替代暴力私有反射。

## 03 深拷贝浅拷贝

这部分表面是在问 API，实际上面试官在考你对 **Java 堆/栈内存模型** 的清晰认知，核心关键词是：**只复制引用地址** 还是 **递归复制堆里的实际对象**。

### 深拷贝和浅拷贝的核心区别

> 💡 **Q：什么是深拷贝和浅拷贝？它们的区别是什么？**

> 📝 两者对**基本数据类型**的处理一样（直接复制数值），核心区别全在对**引用类型成员变量**的处理上：
> - **浅拷贝**：只创建外层对象的新壳子，对于里面的引用类型字段（比如 `User` 里挂着一个 `List<Order>` 或 `Address` 对象），**只把引用地址原封不动拷过去**。结果就是原对象和新副本的引用字段指向堆里的**同一块实体**——改新副本里的 `List`，原对象的 `List` 也跟着被改坏。Java 默认的 `Object.clone()` 就是浅拷贝（而且目标类必须实现标记接口 `Cloneable`，并把 `protected` 的 `clone()` 重写成 `public`，否则直接抛 `CloneNotSupportedException`）。
> - **深拷贝**：不仅拷贝外层对象，还会**递归拷贝**内部所有引用字段指向的实际对象，整个对象树在堆里完全独立，改副本绝不影响原对象。

### 如何实现深拷贝

> 💡 **Q：项目里让你实现一个对象的深拷贝，你会怎么选方案？各有什么坑？**

> 📝 工程里基本不会靠“一层层手动重写 `clone()`”来做深拷贝——一旦对象嵌套三四层，新增一个字段忘了补 `clone()` 就会悄悄退化成浅拷贝，维护成本极高。实际项目按性能要求和对象复杂度分三种选型：
> 1. **拷贝构造器 / MapStruct（高并发核心链路首选）**：性能最好、编译期类型安全、无反射无序列化开销；配合 MapStruct 配置嵌套对象映射即可自动生成纯 Java 深拷贝代码。
> 2. **JSON 序列化再反序列化（Jackson / Gson，通用业务最省事）**：比如用 Jackson 把对象转成字节数组或 JSON 再读回来，代码两行搞定、不侵入实体类。但面试一定要主动点出它的**三个坑**：走反射与编解码，高并发下性能偏低；遇到接口/抽象类或泛型集合容易丢失具体子类类型；对象图里一旦有**循环引用**会直接栈溢出报错。
> 3. **Java 原生序列化（`ObjectOutputStream` / `ObjectInputStream`）**：要求整棵对象树的所有类都实现 `Serializable` 接口，体积重、速度慢且有安全风险，但优势是**天然支持对象图里的循环引用**，在极少数复杂内存对象复制场景下可以兜底。

> 🔎 **追问1：平时经常用的 `Spring BeanUtils.copyProperties` 是深拷贝还是浅拷贝？**

**是浅拷贝！** 它只按同名属性把源对象字段值赋给目标对象，碰到嵌套对象或集合（例如 `List<Item>`）时，只是把引用地址复制过去。如果复制完后你对目标 DTO 里的子列表做修改，源对象的数据会被静默污染。另外提一个实操小细节：Spring 的 `BeanUtils.copyProperties(source, target)` 是**源在前、目标在后**，而 Apache Commons 的同名方法是反过来的 `(dest, orig)`，团队里混用导错包极容易把数据清空。

### String与浅拷贝

> 💡 **Q：`String` 也是引用类型，为什么浅拷贝一个对象后，改副本的 `String` 字段，原对象没变？**

> 📝 因为 **`String` 是不可变类**。浅拷贝确实只把 `name` 的引用地址复制给了副本，但当你执行 `copy.setName("NewName")` 时，并不是原地修改堆里原来那个字符串对象的字符数组，而是让副本的 `name` 引用**指向了一个全新的字符串对象**，原对象的引用依然稳稳指着老字符串，所以表面看起来互不影响。
>
> 同理，`Integer`、`Long`、`BigDecimal`、`LocalDateTime` 这些**不可变对象**在浅拷贝里都是安全的；真正容易互相污染的是 **`Date`、`StringBuilder`、数组、`List`、`Map` 以及自定义可变实体类**。

## 04 异常机制

异常机制是面试里最容易被顺着一条线连问到底的基础板块：从 `Error / Exception` 分层，一路追到受检异常与事务回滚、`finally` 字节码返回值陷阱、`try-with-resources`，最后收口到工程异常体系与性能坑。

### Error 和 Exception 的区别

> 💡 **Q：`Error` 和 `Exception` 有什么区别？`OutOfMemoryError` 能不能捕获？**

> 📝 两者都继承自 `Throwable`，但代表的问题级别完全不同：
> - **`Error`**：代表 JVM 或底层系统级的严重故障，比如 `OutOfMemoryError`、`StackOverflowError`、`NoClassDefFoundError`。这类错误通常意味着运行环境已经失稳，业务代码很难优雅恢复，一般不建议盲目捕获后硬撑着继续跑。
> - **`Exception`**：代表程序运行期可预期或可处理的异常情况（比如网络超时、文件不存在、参数非法、空指针），应该按分层策略捕获、重试、降级或转换为清晰的业务错误码。

> 🔎 **追问1：`OutOfMemoryError` 到底能不能 `try-catch`？捕了有用吗？**

语法上确实能 `catch`，因为 `Error` 也是 `Throwable` 的子类，但**绝大部分时候不该捕、捕了也没用**。只有极少数边界情况有意义：比如某段代码一次性尝试申请一个 2GB 超大数组触发 OOM，因为分配压根没成功，堆内存本身并没耗尽，捕获后释放上下文进程还能继续服务；但如果是因为内存泄漏导致老年代彻底塞满引发 OOM，强行吞掉只会让服务陷入“不停 Full GC、彻底假死”的僵尸状态，正确做法是配置 `-XX:+HeapDumpOnOutOfMemoryError` 保留现场快照，让进程快速失败由 K8s 重启兜底。

### 受检异常和运行时异常

> 💡 **Q：受检异常（Checked Exception）和运行时异常（RuntimeException）有什么区别？在 Spring 里有什么坑？**

> 📝 两者都在 `Exception` 体系下，核心区别是**编译器是否强制要求你处理**：
> - **受检异常**（除 `RuntimeException` 以外的 `Exception` 子类，如 `IOException`、`SQLException`、`ClassNotFoundException`）：编译期强制检查，方法里要么立刻 `try-catch`，要么在方法签名上显式 `throws`。它强调的是**外部环境不可控因素**，逼调用方思考降级或兜底。
> - **运行时异常**（`RuntimeException` 及其子类，如 `NullPointerException`、`IllegalArgumentException`、`IndexOutOfBoundsException`）：编译期不强制捕获，大多代表**代码逻辑缺陷或非法状态**，也常被业务框架拿来定义自定义业务异常，避免满屏 `throws` 污染接口签名。

> 🔎 **追问1：把受检异常和 Spring 事务放一起看，最容易踩什么坑？**

**Spring `@Transactional` 默认只对 `RuntimeException` 和 `Error` 自动回滚，遇到受检异常（如 `IOException`、`SQLException`）默认是不回滚的！** 工程规范里，几乎所有声明式事务都会显式写上 `@Transactional(rollbackFor = Exception.class)`，防止抛了受检异常却把半截脏数据提交进数据库。

### throw 和 throws 的区别

> 💡 **Q：`throw` 和 `throws` 有什么区别？**

> 📝 位置和职责完全不同：
> - **`throw`**：写在**方法体内部**，后面跟一个具体的**异常实例对象**，表示“此时此刻真的把异常抛出去”，执行后当前方法立即中断控制流。
> - **`throws`**：写在**方法签名后面**，后面跟一个或多个**异常类名**，表示“声明这个方法可能会抛这些异常，交由调用方去处理”。

```java
public User loadUser(Long id) throws IOException { // throws：方法签名声明可能抛出的异常类型
    if (id == null || id <= 0) {
        throw new IllegalArgumentException("用户 ID 非法"); // throw：方法体内主动抛出异常实例
    }
    return readFromFile(id);
}
```

### finally 一定会执行吗

> 💡 **Q：`finally` 里的代码一定会执行吗？`try` 和 `finally` 里都有 `return` 会发生什么？**

> 📝 只要 JVM 还能正常继续推进当前线程的控制流，不管 `try` 块正常结束还是抛了异常、`return` 了，`finally` 都会执行。但它**不是 100% 绝对执行**，常见例外包括：
> - 代码压根没进到 `try` 块就已经提前返回或抛异常；
> - `try` / `catch` 中执行了 `System.exit(0)` 直接终止 JVM；
> - 当前线程在 `try` 里陷入死循环或永久死锁；
> - JVM 进程被 `kill -9` 强杀、机器断电；
> - 当前线程是**守护线程（Daemon Thread）**，所有非守护用户线程全部结束后 JVM 直接退出，守护线程的 `finally` 可能来不及执行。

> 🔎 **追问1：`try` 里 `return x`，然后 `finally` 里修改 `x` 或直接写 `return`，返回值到底是谁？**

直接看下面这两段经典代码，把字节码底层逻辑讲清楚就行：

```java
// 案例 1：finally 改局部变量，不影响已暂存的基本类型返回值
public int demo1() {
    int x = 1;
    try {
        return x;      // 1. 先把 x 的当前值 1 拷贝进临时返回槽位
    } finally {
        x = 2;         // 2. 改的是局部变量 x，临时槽位里依然是 1
    }                  // 3. 最终返回 1！（但如果是可变对象修改其内部属性，外部能看到变化）
}

// 案例 2：finally 直接写 return（严重反模式！）
public int demo2() {
    try {
        throw new RuntimeException("核心业务报错");
    } finally {
        return 0;      // 直接覆盖正常返回值，更可怕的是会把 try 里的异常彻底吞掉！
    }
}
```

面试直接给出明确工程表态：**`finally` 只做资源释放与状态清理，绝对不要在里面写 `return`，否则不仅覆盖返回值，还会把 `try` 块里抛出的真实异常悄悄吞掉，线上排障直接抓瞎。**

> 🔎 **追问2：JDK 7 的 `try-with-resources` 比传统 `try-finally` 关流好在哪里？**

只要资源类实现了 `AutoCloseable` 接口，用 `try (InputStream in = ...)` 写不仅代码清爽，更重要的是解决了**异常覆盖（丢根因）**问题。在传统 `try-finally` 里，如果 `try` 块读文件抛了异常，`finally` 里 `close()` 又抛了第二个异常，外层收到的只有 `close()` 的异常，原本真正导致失败的主异常被彻底吞了；而 `try-with-resources` 编译后会保留主异常，把 `close()` 抛出的异常通过 `addSuppressed()` 挂载到主异常的**被抑制异常列表**里，排查日志一眼就能看到完整因果链。

### 异常处理的最佳实践

> 💡 **Q：在真实后端项目里，你是怎么设计异常体系和避免异常性能坑的？**

> 📝 工程里我会围绕**清晰分层、可观测、控开销**三点来落地：
> - **业务异常与系统异常隔离**：自定义 `BizException`（继承 `RuntimeException`），携带明确业务错误码、对用户友好的提示语和原始 `cause` 链；非预期 Bug 或中间件故障归入系统异常，对外只返通用提示，绝不把内部堆栈和 SQL 泄露给前端。
> - **全局统一收口**：在 Web 层用 `@RestControllerAdvice` + `@ExceptionHandler` 统一拦截，业务异常打 `WARN` 日志避免刷爆告警，系统异常打 `ERROR` 并附带 `traceId` 和关键请求入参。
> - **绝不用异常控制正常业务流程（性能大坑）**：构造异常对象时，父类 `Throwable` 会调用本地方法 `fillInStackTrace()` 抓取整个线程调用栈，这是一个非常重的操作。高并发热点路径如果拿抛异常当 `if-else` 分支用，CPU 会迅速飙升、吞吐量暴跌。常规校验优先用返回值或 `Result` 封装；极高频场景若确需轻量异常，甚至可以通过重写 `fillInStackTrace()` 返回 `this` 省掉爬栈开销。

## 05 代理

动态代理是 **Spring AOP、事务控制（`@Transactional`）、MyBatis Mapper、RPC 客户端（Dubbo / OpenFeign）** 共同的底层骨架。面试官问代理，一定会追问“JDK 代理为什么必须有接口”“CGLIB 的局限”“Spring Boot 为什么改默认策略”以及“同类自调用为什么代理失效”。

### JDK 动态代理& CGLIB

> 💡 **Q：什么是动态代理？JDK 动态代理和 CGLIB 有什么区别？**

> 📝 动态代理的核心价值是：**在不改动目标类源码的前提下，在运行期生成代理对象，对目标方法做统一的横切增强**（比如打日志、鉴权、开启和提交事务、统计耗时、远程 RPC 发包）。Java 生态主要有两种实现：
> 1. **JDK 动态代理（Java 原生）**：核心是 `java.lang.reflect.Proxy` 和 `InvocationHandler`。运行期在内存里动态生成一个实现了目标接口的代理类字节码，把所有接口调用都转交给 `InvocationHandler.invoke()`，再通过反射调目标对象。**硬限制是目标类必须实现接口**。
> 2. **CGLIB 动态代理（基于 ASM 字节码框架）**：核心是 `Enhancer` 和 `MethodInterceptor`。运行期直接动态生成一个**继承自目标类的子类**，通过重写父类方法把拦截增强逻辑织进去。**优势是不要求目标类实现接口**。

| 对比维度 | JDK 动态代理 | CGLIB 动态代理 |
|---|---|---|
| 底层实现 | JDK 原生生成实现类字节码 + 反射调用 | ASM 生成目标类的**子类**字节码 + `FastClass` 索引调用 |
| 目标类要求 | **必须实现接口** | 无需接口，但目标类不能是 `final` |
| 无法增强的方法 | 非接口定义的方法 | `final`、`private`、`static` 方法 |
| 性能表现 | JDK 8+ 创建快、运行期经 JIT 优化同样很快 | 生成字节码稍慢且占 Metaspace；运行期免反射调用稳定 |

### 为什么 JDK 代理必须基于接口

> 💡 **Q：为什么 JDK 动态代理强制要求目标类必须实现接口？不能像 CGLIB 那样直接继承目标类吗？**

> 📝 根本原因是 **Java 类的单继承机制**。把 JDK 动态代理在运行期生成的代理类字节码反编译出来，它的类声明长这样：

```java
// JDK 动态代理在运行期动态生成的代理类结构示意
public final class Proxy0 extends java.lang.reflect.Proxy implements UserService {
    public Proxy0(InvocationHandler h) {
        super(h); // 父类 Proxy 内部持有 protected InvocationHandler h
    }

    @Override
    public void createOrder() {
        // 把方法调用统一委托给 InvocationHandler.invoke(...)
        super.h.invoke(this, m3, null);
    }
}
```

一眼就能看穿：生成的代理类为了复用 `Proxy` 类里的 `InvocationHandler h` 和代理基础设施，**底层已经显式 `extends Proxy` 了**。Java 语法规定一个类只能有一个直接父类，既然父类名额已经被 `Proxy` 占掉，它就不可能再去 `extends UserServiceImpl`，只能退而求其次通过 `implements` 目标接口来保持类型兼容——这就是 JDK 代理必须基于接口的源码级真相。

> 🔎 **追问1：那 CGLIB 基于继承机制，有哪些天然限制？**

因为 CGLIB 是靠“生成目标类的子类 + 重写方法”来织入增强逻辑的，凡是 Java 语法里**不允许继承或重写**的东西，CGLIB 统统无能为力：
- **`final` 类**：不能被继承，尝试代理直接报错。
- **`final` 方法**：子类无法重写，代理拦截不会生效，调用会直接透传到父类原方法。
- **`private` 方法**：对子类不可见，无法重写增强。
- **`static` 方法**：属于类而不是对象实例，不存在多态分派，同样无法拦截。

> 🔎 **追问2：Spring 和 Spring Boot 默认分别选哪种代理？为什么 Spring Boot 2.x 起默认改用 CGLIB 了？**

这是一个很拉分的实战追问，先把两个框架的默认策略说清楚：
- **原生 Spring Framework**：默认 `proxyTargetClass = false`，即**目标类有接口就用 JDK 动态代理，没有接口才退回 CGLIB**。
- **Spring Boot 2.x 及以后**：默认把 `spring.aop.proxy-target-class` 设成了 **`true`**，只要代理的是具体类，就**默认优先用 CGLIB**（像 MyBatis Mapper 这种只有接口没有实现类的，依然走 JDK 代理）。

**为什么 Spring Boot 要改默认值？并不是网上常说的“CGLIB 比 JDK 代理快”**（到了 JDK 8+，JDK 动态代理生成快、JIT 内联后运行也不慢）。真正的原因是**避免按实现类注入时直接报错**！在传统 JDK 代理模式下，只要 `UserServiceImpl` 实现了某个接口，Spring 容器里放的是实现了该接口的 `Proxy0`，它**不是 `UserServiceImpl` 的子类**；此时如果某个业务类写了 `@Autowired private UserServiceImpl userService;`（按实现类注入而不是按接口注入），项目启动直接报 `BeanNotOfRequiredTypeException`。统一改用 CGLIB 生成子类代理后，不管是按接口注入还是按具体实现类注入都能无缝兼容，大大减少了团队踩坑。

> 🔎 **追问3：顺着代理问一句，为什么 Spring 里同一个类内部 `this.methodB()` 自调用，`@Transactional` 或 AOP 会失效？**

因为动态代理生效的前提是**请求必须从外部先打到代理对象上**，由代理对象执行前置增强后再转发给目标对象。在目标对象内部直接写 `this.methodB()` 时，`this` 指向的是**被包裹在里面的原始目标对象**，请求完全绕过了外层代理壳子，拦截器压根没机会执行。常见解法是拆分成两个独立 Bean 互相注入，或者注入自身代理对象 / 通过 `AopContext.currentProxy()` 拿到当前代理去调。

### 静态代理 vs 动态代理

> 💡 **Q：静态代理和动态代理有什么区别？各自适合什么场景？**

> 📝 **静态代理**是在**编译期**就手写好固定的代理类 `.java` 文件（例如给 `UserService` 专门手写一个 `UserServiceLogProxy`）。优点是结构直观、运行期零额外生成开销；致命缺点是**类爆炸和强耦合**——100 个 Service 要加统一日志就得写 100 个代理类，接口一改方法所有代理类都要跟着改。
>
> **动态代理**把代理类的生成推迟到**运行期**，由 JVM 或字节码库动态产出字节码。我们只需写一套通用的 `InvocationHandler` 或 `MethodInterceptor` 增强模板，就能无侵入地织入成百上千个业务类里，实现横切逻辑的彻底解耦与复用。

## 06 String相关

`String` 是 Java 基础面试里几乎必考的“常青树”：从 JDK 8 到 JDK 9 的底层数组演进、不可变设计、字符串常量池位置变迁、`intern()` 经典真题，到循环拼接为什么把 GC 拖垮，每一个点都可以顺着往下挖得很深。

### String 的底层实现

> 💡 **Q：`String` 底层是怎么实现的？JDK 8 和 JDK 9+ 有什么核心变化？**

> 📝 **JDK 8 及以前**，`String` 底层是 `private final char value[]`，每个 `char` 固定占 **2 字节**（UTF-16 编码）。
>
> **JDK 9 及以后**，引入了**紧凑字符串（Compact Strings）**优化，底层改成了 **`private final byte[] value` 加上 1 字节编码标记 `private final byte coder`**（`LATIN1 = 0`，`UTF16 = 1`）。
>
> **为什么要动这个大手术？** 官方对大量生产级 Java 服务做过堆快照统计，发现堆里往往有 **25%～30% 的空间被 `String` 对象占着**，而后端系统里的字符串绝大部分都是纯 ASCII/Latin-1 字符（JSON 字段名、URL、SQL、UUID、英文日志）。用 `char[]` 存它们时，每个字符高 8 位全是 0，相当于白白浪费了一半内存！改成 `byte[] + coder` 后，只要全是 Latin-1 字符就按 1 字节存，字符串内存直接砍半，顺带大幅降低堆占用和 GC 频率；一旦包含中文等双字节字符，则自动切回 `UTF16`（仍占 2 字节/字符），业务代码完全无感。

### String 为什么不可变

> 💡 **Q：为什么 `String` 被设计成不可变的？底层是怎么保证不可变的？**

> 📝 设计成不可变换来了四大核心收益：
> 1. **字符串常量池复用省内存**：只有内容永远不变，JVM 才敢放心让成百上千处代码共享常量池里的同一个字符串对象，不用担心某处改了内容把别人全带歪。
> 2. **哈希值懒加载缓存，天生适合当 `HashMap` 的 Key**：`String` 内部有个 `hash` 字段，第一次算完 `hashCode()` 就缓存下来，以后每次查 `HashMap` 直接 O(1) 拿缓存结果，根本不用重算；如果 `String` 可变，改完内容哈希值变了，放进 `HashMap` 就永远找不到了。
> 3. **天然线程安全**：多线程并发读共享字符串无需任何同步锁。
> 4. **系统级安全性**：类名、文件路径、数据库连接 URL、网络主机名、鉴权令牌全是 `String`。如果可变，调用底层校验方法通过后再在外部偷偷把路径改成 `/etc/passwd`，安全防线就彻底崩了。

> 🔎 **追问1：`String` 的不可变是怎么实现的？光靠 `final` 修饰数组够吗？**

**光靠 `final` 修饰数组绝对不够**——`final` 只能保证 `value` 这个引用不能指向新数组，但数组里面的元素依然可以被改！`String` 真正的不可变靠三道防线合围：
1. `value` 数组用 **`private final`** 修饰，且类内部不暴露任何修改数组元素的 public 方法；所有看似“修改”的方法（`substring`、`replace`、`concat`）全都是拷贝创建并**返回一个全新的 `String` 对象**；
2. 构造器传入外部 `char[] / byte[]` 时，会先做防御性拷贝（`Arrays.copyOf`），防止调用方拿着原数组引用在外部篡改；
3. `String` 类本身被 **`final`** 修饰，禁止被继承后通过重写方法破坏不可变契约。

（如果面试官追问“用反射硬改 `value` 呢”：JDK 8 下确实能强改，但会瞬间破坏常量池共享语义和 `HashMap` 哈希一致性，属于严重事故；到了 JDK 9+/17 强封装下，默认直接抛 `InaccessibleObjectException` 拒绝反射侵入。）

### 字符串常量池

> 💡 **Q：什么是字符串常量池？它在 JVM 里的位置怎么演进的？`new String("hello")` 会创建几个对象？**

> 📝 字符串常量池本质上是 JVM 维护的一张底层哈希表（`StringTable`），用来缓存和复用相同内容的字符串字面量。
>
> **位置演进（常和 JVM 联动考察）**：
> - **JDK 6**：位于**永久代（PermGen）**，空间固定很小，大量动态入池极易触发 `OutOfMemoryError: PermGen space`。
> - **JDK 7 起**：移到了**堆（Heap）**中，既能随堆内存弹性伸缩，也能参与正常的垃圾回收。
> - **JDK 8 及以后**：虽然永久代被本地内存里的元空间（Metaspace）替代，但**字符串常量池依然留在堆中**。

> 🔎 **追问1：`new String("hello")` 到底会创建几个对象？**

分两种情况答精准：
- **如果常量池里原本还没有 `"hello"`**：一共创建 **2 个对象**——类加载或执行到字面量时先在字符串常量池里建 1 个 `"hello"` 对象，随后 `new String(...)` 再在堆上新建 1 个 `String` 对象（注意两者底层的 `value` 字符数组其实是指向同一份的）。
- **如果常量池里早就有了 `"hello"`**：只在堆上新建 **1 个** `String` 对象。

### intern 方法

> 💡 **Q：`intern()` 方法是干嘛的？JDK 6 和 JDK 7+ 的行为差异为什么经常考？**

> 📝 `s.intern()` 的语义是：检查字符串常量池里有没有内容等于 `s` 的字符串；有就直接返回池里的引用；**关键差异在“如果池里没有怎么办”**：
> - **JDK 6（常量池在永久代）**：池里没有时，会在永久代常量池里**新拷贝复制一份完整的字符串对象**，再返回这个新地址。
> - **JDK 7+（常量池搬进了堆）**：为了省内存，池里没有时**不再复制对象，而是直接把堆里现有对象 `s` 的引用地址登记进常量池**，然后返回的就是 `s` 自己！

来看两道面试出镜率极高的原题，把它们彻底跑透：

```java
// 经典题 1：动态拼出的字符串首次入池
// 底层先在常量池放 "a" 和 "b"，再通过 StringBuilder 拼出堆上的新对象 "ab"（此时池里还没有 "ab"！）
String s1 = new String("a") + new String("b");
s1.intern();        // JDK 7+：池里没有 "ab"，直接把 s1 的堆引用记进常量池！
String s2 = "ab";   // 字面量去池里查，拿到的正是刚刚记进去的 s1 的引用
System.out.println(s1 == s2); // JDK 7+ 输出 true；JDK 6 输出 false！

// 经典题 2：换成 "java" 为什么结果反了？
String s3 = new String("ja") + new String("va");
s3.intern();        // 陷阱："java" 早在 JVM 启动加载内部类时就已经进入常量池了！
String s4 = "java"; // 拿到的是 JVM 启动时池里已有的那份旧引用，不是 s3
System.out.println(s3 == s4); // 即使在 JDK 7+ 也输出 false！
```

**工程避坑提醒**：`intern()` 适合处理**重复率极高、枚举值有限**的字符串（比如海量日志里的国家码、状态名）以节省堆内存；千万不要对高基数、几乎不重复的字符串（如订单号、UUID、请求 ID）调 `intern()`，否则会把底层 `StringTable` 哈希表撑爆、拉长冲突链表，反而严重拖慢性能和增加 GC 根扫描耗时。

### String、StringBuffer、StringBuilder 的区别

> 💡 **Q：`String`、`StringBuffer`、`StringBuilder` 有什么区别？为什么不让在循环里用 `+` 拼字符串？**

> 📝 三者核心区别在**可变性**和**线程安全**：
> - **`String`**：不可变，天然线程安全；每次拼接都会产生新对象，适合常量或极少量拼接。
> - **`StringBuilder`**（JDK 5 引入）：继承 `AbstractStringBuilder`，内部数组**可变**（默认初始容量 16，容量不够时按 **`2 * oldCapacity + 2`** 扩容），**不加锁、非线程安全**，单线程下拼接性能最优，是日常开发的首选。
> - **`StringBuffer`**：同样继承 `AbstractStringBuilder` 可变，但几乎所有修改方法都加了 **`synchronized`** 同步锁，线程安全但有锁竞争开销，仅在极少数“多个线程共享同一个缓冲对象并发拼接”时才考虑。

> 🔎 **追问1：不是说编译器会自动把 `+` 优化成 `StringBuilder` 吗，为什么循环里写 `res += item` 还是特别慢？**

把三个场景彻底拆开讲，面试官一听就知道你看过字节码：
1. **纯字面量相加（`"a" + "b" + "c"`）**：编译期常量折叠，直接编译成 `"abc"`，运行期零开销。
2. **单行带变量拼接（`String s = a + b + c;`）**：JDK 8 编译器自动优化成一次 `new StringBuilder().append(a).append(b).append(c).toString()`；JDK 9+ 更进一步，改用 `invokedynamic` 委托给 `StringConcatFactory`，提前算好所有片段总长度、一次性分配精确大小的 `byte[]` 直接拷入，连中间 `StringBuilder` 对象都省了。
3. **但在 `for` 循环里写 `res = res + item` 彻底翻车**：编译器只看单条语句，不会帮你把对象提到循环外面！
   - JDK 8 下，**每跑一轮循环**都会新 `new` 一个 `StringBuilder`，把越来越长的旧 `res` 完整拷贝进去，append 新串，再 `toString()` 造一个新 `String`；
   - 即便到了 JDK 9+，每轮循环依然要重新分配一块越来越大的 `byte[]`，把之前拼好的全部字符再完整拷贝一遍！
   - 循环 `N` 次，总字符拷贝量变成 `1 + 2 + ... + N = O(N^2)`！拼几万次不仅 CPU 暴涨，还会瞬间制造海量短命大数组把年轻代打满、触发高频 Young GC。

正确写法永远是**把 `new StringBuilder(预估总长度)` 建在循环外面**，循环里只做 `append`，把复杂度拉回线性 `O(N)`。

### String 的长度限制

> 💡 **Q：`String` 有最大长度限制吗？**

> 📝 有，而且**编译期**和**运行期**限制来源完全不同：
> - **编译期（字符串字面量）**：字面量会写入 `.class` 文件常量池的 `CONSTANT_Utf8_info` 结构，长度字段是无符号 2 字节（`u2`，最大 65535 字节），`javac` 实际限制为 **65534 字节**（注意是 UTF-8 字节数，一个中文占 3 字节，所以中文单段字面量约 2 万多字就编译报错）。
> - **运行期（动态拼接生成）**：底层数组下标是 `int` 类型，理论上限约为 **`Integer.MAX_VALUE`**（约 21 亿字节/字符，具体受数组头留余影响），实际生产里远远到不了这个数，早就先撞上 JVM 堆内存上限触发 `OutOfMemoryError` 了。

## 07 迭代器

### 为什么要有 Iterator？for-each 循环的本质

> 💡 **Q：Java 都有普通 `for` 循环了，为什么还要设计 `Iterator`？增强 `for` 循环（`for-each`）底层是什么？**

> 📝 **`Iterator` 解决的是“统一遍历接口”与“数据结构解耦”**（经典迭代器模式）。不同容器底层千差万别：`ArrayList` 靠下标、`LinkedList` 靠指针、`HashSet` 靠哈希桶和树。有了 `Iterator` 提供的统一 `hasNext()` / `next()`，上层业务代码完全不用关心容器内部实现，就能用同一套方式遍历所有 `Collection`。
>
> **增强 `for` 循环（`for-each`）本质上是编译期语法糖**，要分两种对象看反编译结果：
> - 遍历**集合（实现 `Iterable` 接口）**：编译后会直接转成 `Iterator` 的 `while (it.hasNext()) { ... }` 调用。
> - 遍历**普通数组**：编译后会转成普通的下标 `for (int i = 0; i < arr.length; i++)` 循环，并不创建迭代器对象。

> 🔎 **追问1：既然 `for-each` 遍历集合底层就是 `Iterator`，为什么在 `for-each` 里删元素会报错？**

因为 `for-each` 把背后的那个迭代器对象藏起来了，你拿不到它的引用，只能直接调 `list.remove(x)`。这一删改变了集合的结构版本号 `modCount`，但隐形迭代器手里记的预期版本号 `expectedModCount` 没同步更新，下一轮调 `next()` 检查不一致，直接触发 **Fail-Fast** 抛出 `ConcurrentModificationException`。

**隐藏神坑（面试高阶加分）**：在 `ArrayList` 的 `for-each` 里，如果恰好删的是**倒数第二个元素**，程序竟然**不会抛异常**！原因是 `ArrayList` 迭代器的 `hasNext()` 只判断 `cursor != size`；删掉倒数第二个元素后 `size` 减 1，刚好撞上已经往前走了一步的 `cursor`，`hasNext()` 返回 `false` 直接提前退出循环了，压根没走到下一轮 `next()` 里的校验——结果不报错，但最后一个元素被静默漏掉了！

**正确的遍历删除写法**：
1. 显式获取 `Iterator`，调用 **`iterator.remove()`**（它会在删除后把 `expectedModCount = modCount` 同步对齐）。
2. **JDK 8+ 最推荐 `list.removeIf(item -> 条件)`**：不仅彻底避免并发修改异常，底层对 `ArrayList` 还做了专门优化——先用 `BitSet` 一趟扫出要删的下标，再一次性把留下的元素前移紧凑，把循环删除的 `O(n^2)` 搬移直接优化到了 **`O(n)`**！

### Fail-Fast机制

> 💡 **Q：什么是 Fail-Fast（快速失败）和 Fail-Safe（安全失败）机制？它们是怎么实现的？**

> 📝 **Fail-Fast（快速失败）** 是 `java.util` 非并发集合（`ArrayList`、`HashMap` 等）的防御性错误检测机制：一旦发现迭代期间容器结构被意外修改，宁可立刻抛异常停下来，也绝不闷声吐出错乱数据。
>
> **实现原理**：
> 1. 集合内部维护一个结构修改计数器 `modCount`，每次增删、清空或扩容（仅修改已有索引的值不算结构修改）都会让 `modCount++`。
> 2. 创建迭代器时，迭代器把当前 `modCount` 拍一份快照存在 `expectedModCount` 里。
> 3. 此后每次调用 `next()` 或 `remove()`，都会先执行 `checkForComodification()` 比对 `modCount == expectedModCount`，一旦不等，立即抛出 `ConcurrentModificationException`。

> 🔎 **追问1：Fail-Fast 能用来保证线程安全吗？Fail-Safe 集合是怎么做到不抛异常的？**

**Fail-Fast 绝对不是线程安全机制**，它连 `modCount` 都不是 `volatile` 的，只是单线程误用和并发冲突时的“尽力报警器”。

真正支持边遍历边修改且不抛 `ConcurrentModificationException` 的是 `java.util.concurrent` 包下的 **Fail-Safe（安全失败）集合**，常见分两类实现：
- **快照型（如 `CopyOnWriteArrayList`）**：迭代器创建时直接锁住旧数组引用，写线程全在复制的新数组上改，遍历期间全程安全但看不到新写入的数据。
- **弱一致性型（如 `ConcurrentHashMap`）**：遍历过程中如果其他线程增删了元素，不会抛异常，已扫过的桶不会回头，未扫到的桶可能看到新修改。

## 08 泛型

泛型是 Java 5 引入的核心特性，面试官不会只让你背“伪泛型、类型擦除”，而是会往深处挖：**擦除后在字节码里长什么样？重写方法签名不对齐靠什么兜底（桥接方法）？JSON 框架运行期怎么破除擦除拿到真实泛型？以及 `? extends T` 和 `? super T` 到底怎么用大白话分清？**

### 什么是泛型？什么是类型擦除？

> 💡 **Q：谈谈你对 Java 泛型的理解？什么是类型擦除？会带来哪些限制？**

> 📝 泛型的核心价值是**把类型转换错误从运行期提前暴露到编译期**（消除大量强制转型带来的 `ClassCastException`），同时实现高度通用的数据结构与算法复用。
>
> 但 Java 为了兼容 JDK 5 以前的老版本字节码，没有修改 JVM 指令集，而是采用了**编译期类型擦除（伪泛型）**方案：泛型参数只存在于源码和编译检查阶段，编译生成 `.class` 文件时会被全部擦掉：
> - **无界类型参数 `<T>`** 擦除为 **`Object`**；
> - **有界类型参数 `<T extends Comparable>`** 擦除为它的**第一个上界 `Comparable`**；
> - 编译器会在实际读取元素的地方自动帮你补上一条字节码强转指令 `checkcast`。
>
> 正因为擦除，运行期 `new ArrayList<String>().getClass() == new ArrayList<Integer>().getClass()` 结果是 **`true`**，同时衍生出四个常见语法限制：
> 1. 不能用基本类型作泛型参数（如 `List<int>`，必须用包装类 `Integer`，因为擦除后按 `Object` 存）。
> 2. 不能直接 `new T()` 或 `new T[10]`（运行期 JVM 根本不知道 `T` 具体是什么类，工程里通常传 `Class<T>` 靠反射构造）。
> 3. 不能用 `instanceof List<String>` 判断泛型实参。
> 4. 类的静态方法不能直接使用类上声明的泛型 `<T>`，必须自己独立声明成泛型方法。

> 🔎 **追问1：类型擦除后，子类重写泛型父类的方法，签名对不上怎么办？（桥接方法）**

这是非常硬核的底层加分点。假设有这样一对父子类：

```java
class Box<T> {
    public void set(T value) {}         // 擦除后字节码签名：set(Object)
}

class IntBox extends Box<Integer> {
    @Override
    public void set(Integer value) {}   // 字节码签名：set(Integer)
}
```

按 JVM 方法分派规则，`set(Object)` 和 `set(Integer)` 参数列表不同，根本不是重写（Override）而是重载（Overload），多态就失效了！

为了保住多态，编译器会在 `IntBox` 的字节码里**偷偷自动生成一个合成的桥接方法（Bridge Method）**：

```java
// 编译器自动生成的桥接方法（源码不可见，字节码可见）
public void set(Object value) {
    this.set((Integer) value); // 先强转校验类型，再转发给真正重写的 set(Integer)
}
```

这样当你拿父类引用 `Box b = new IntBox()` 调 `b.set(...)` 时，多态就会命中这个桥接方法，既正确走到了子类逻辑，又在传入非 `Integer` 时自动抛出 `ClassCastException`。这也是为什么反射调 `getDeclaredMethods()` 时有时会多出一个 `method.isBridge() == true` 的方法。

> 🔎 **追问2：既然运行期泛型会被擦除，那 Jackson / Gson / FastJson 是怎么拿到 `List<User>` 里的 `User` 类型的？**

擦除掉的是**普通对象实例和局部变量**上的类型实参，但**类的继承签名、成员变量声明、方法参数和返回值**里的泛型元信息，编译器依然完整记录在 `.class` 文件的 **`Signature` 属性表**里！

所以 Jackson 的 `new TypeReference<List<User>>() {}`（或者 Gson 的 `TypeToken`）玩的正是这一招：末尾那对花括号 `{}` 创建了一个**匿名内部子类**，把 `List<User>` 固化在了父类的泛型签名上；运行期只要调用 `getClass().getGenericSuperclass()` 拿到 `ParameterizedType`，就能把真实的 `User.class` 完整抠出来！

### 【拓展】 通配符与 PECS 原则

> 💡 **Q：`List<?>`、`List<? extends T>` 和 `List<? super T>` 有什么区别？怎么记住谁只读、谁只写？**

> 📝 这三个通配符核心解决的是**泛型不支持协变**的问题（注意：`Apple` 是 `Fruit` 的子类，但 `List<Apple>` **不是** `List<Fruit>` 的子类！）。记读写权限千万别死背，用**“水果篮子”大白话**套进 **PECS 原则（Producer Extends, Consumer Super）** 一秒记住：
>
> 假设继承链是 `Object > Fruit > Apple > RedApple`：
> 1. **`List<? extends Fruit>`（上界通配符 — 只读不写，Producer 生产者）**：
>    - 含义：手里这个篮子装的是**某一种**水果，可能是苹果篮 `List<Apple>`，也可能是香蕉篮 `List<Banana>`，但编译期不确定到底是哪一种。
>    - **为什么能读？** 不管它是苹果篮还是香蕉篮，从中拿出来的元素**百分之百是 `Fruit`**，放心按 `Fruit` 读取。
>    - **为什么不能写？** 你想往里塞一个 `Apple`，编译器必须拦住你：“万一这个篮子实际上是 `List<Banana>`，塞苹果进去类型不就乱套了吗！”（唯一允许放的只有 `null`）。
> 2. **`List<? super Apple>`（下界通配符 — 可写、读出只剩 `Object`，Consumer 消费者）**：
>    - 含义：这个篮子至少能装下苹果，它实际可能是苹果篮 `List<Apple>`、水果篮 `List<Fruit>`，甚至是万能筐 `List<Object>`。
>    - **为什么能写？** 不管它是苹果篮、水果篮还是万能筐，往里塞一个 `Apple` 或 `RedApple` **绝对合法**。
>    - **为什么读出来只能当 `Object`？** 万一它实际上是 `List<Object>`，里面可能混了别的东西，取出来谁也不敢保证它是 `Apple` 或 `Fruit`，只能退回最顶层 `Object` 接收。
> 3. **`List<?>`（无界通配符）**：等价于 `List<? extends Object>`，适合写完全不关心具体元素类型的只读工具方法（比如打印列表、判空、取大小）。

JDK 标准库里最经典的范例就是 `Collections.copy` 的方法签名，面试顺口举出来非常惊艳：

```java
// src 是生产者（只从中读数据，用 extends）；dest 是消费者（只往里写数据，用 super）
public static <T> void copy(List<? super T> dest, List<? extends T> src)
```

## 09 IO模型

IO 模型是很多候选人容易自己讲绕晕的地方，最关键是**先把“阻塞/非阻塞”和“同步/异步”彻底拆成两个正交维度**，再用高并发网络编程的真实主线把 `BIO / NIO / AIO` 和 Linux `select / poll / epoll` 串起来。

### 同步和异步

> 💡 **Q：同步和异步到底怎么区分？不要只背“等不等结果”！**

> 📝 想要一辈子不再绕晕，先记住操作系统处理一次网络读请求必然包含**两个阶段**：
> - **第一阶段（等数据就绪）**：数据从网卡到达操作系统内核缓冲区（好比**点完单等后厨把菜炒熟**）。
> - **第二阶段（拷贝数据）**：把数据从内核缓冲区拷贝到应用程序的用户态内存（好比**把菜端到你自己的餐桌上**）。
>
> **同步 vs 异步，看的是第二阶段（把数据从内核拷回用户空间这件事，是谁干的）**：
> - **同步（Synchronous）**：不管前面是干等还是轮询，数据到达内核之后，必须由**用户线程自己主动发起 `read` 系统调用把数据从内核拷进用户内存**（拷贝期间线程必须卡着等拷完）。
> - **异步（Asynchronous）**：用户线程下单留好一块用户缓冲区地址就彻底撒手不管了，**操作系统内核不仅帮你等数据到，还直接把数据拷贝进你的用户内存**，两步全干完了再通过回调通知你直接拿来用。

### 阻塞和非阻塞

> 💡 **Q：那阻塞和非阻塞又看的是哪一步？同步一定阻塞吗？**

> 📝 **阻塞 vs 非阻塞，看的是第一阶段（等数据到达内核缓冲区时，调用线程干不干等）**：
> - **阻塞（Blocking）**：线程发起请求后在窗口原地挂起睡觉，数据没就绪什么也干不了，直到内核把数据准备好才唤醒它。
> - **非阻塞（Non-Blocking）**：线程发起请求后，如果内核还没收到数据，系统调用**立刻返回一个 `EAGAIN/EWOULDBLOCK` 状态码**，线程马上干别的事去，过会儿再来轮询或等事件通知。

> 🔎 **追问1：同步一定阻塞吗？NIO（IO 多路复用）明明是非阻塞，为什么还归类为同步 IO？**

**同步不一定阻塞！** 这是面试最爱挖的辨析题：
- 非阻塞轮询（不断调用非阻塞 `read` 询问是否就绪）和 **IO 多路复用（Java NIO 的 `Selector` / Linux `epoll`）**，在第一阶段都没有把工作线程一对一卡死在某个连接上，所以是**非阻塞**的；
- 但在第二阶段——当 `Selector` 通知你某几个 Socket 数据已经到了内核缓冲区后，**把数据从内核读到用户态 `ByteBuffer` 这一步，依然是应用线程自己同步阻塞完成的**！所以按经典的五种 Unix IO 模型划分，NIO 属于**同步非阻塞 IO**，而不是异步 IO。

### BIO、NIO、AIO 的区别

> 💡 **Q：Java 里的 BIO、NIO、AIO 分别是什么？Linux 下 `select`、`poll`、`epoll` 有什么区别？**

> 📝 先把 Java 三代 IO 模型的主线立清楚：
> - **BIO（同步阻塞 IO）**：传统的 `ServerSocket` + 字节流/字符流。典型模式是**一连接一线程**，客户端连上来如果一直不发数据，服务端线程就一直卡在 `read()` 挂起。模型最简单，但连接数涨到几千上万时，线程栈内存暴涨加上频繁上下文切换，服务器很快扛不住。
> - **NIO（同步非阻塞 IO，JDK 1.4）**：引入三大核心组件——**`Channel`（双向通道）**、**`Buffer`（缓冲区）**、**`Selector`（多路复用器）**。把成千上万个连接都注册到同一个 `Selector` 上，由少量线程轮询真正有读写事件就绪的连接，彻底打破“一连接一线程”瓶颈，是 Netty、Tomcat NIO、RPC、网关的绝对主力。
> - **AIO（异步非阻塞 IO，JDK 7 / NIO.2）**：应用发起读写并传入回调 `CompletionHandler`，由操作系统内核完成全部等待和拷贝后再异步触发回调。虽然理论模型最先进，但**在 Java 生产生态里极少使用**（连 Netty 都曾移除了 AIO 传输层）——核心原因是 Linux 早期原生异步 IO 对网络 Socket 支持并不成熟，底层往往靠线程池模拟，性能和稳定性反而不如成熟的 `epoll`。（注：Linux 5.1+ 推出的 `io_uring` 是新一代真正高性能异步 IO，Netty 也在演进支持）。

> 🔎 **追问1：NIO 的 `Selector` 在 Linux 底层依赖 `epoll`，那 `select`、`poll`、`epoll` 到底区别在哪？**

可以把多路复用想象成“老师照看班里一堆小朋友，谁举手就去管谁”：

| 机制 | 底层存储结构 | 最大连接数 | 每次调用需全量拷贝 fd？ | 找出就绪连接复杂度 |
|---|---|---|---|---|
| **`select`** | 固定大小 `fd_set` 位图 | 默认上限 **1024** | 是（用户态 ↔ 内核态反复拷） | `O(n)` 全表扫描 |
| **`poll`** | 动态数组/链表 | **无固定上限** | 是（依然全量拷贝） | `O(n)` 全表扫描 |
| **`epoll`** | 内核**红黑树** + **就绪链表** | **无固定上限**（仅受内存和文件描述符限制） | **否**（`epoll_ctl` 只注册一次） | **`O(1)`** 直接取就绪链表 |

讲透 `epoll` 为什么能轻松扛住 C10K 甚至百万长连接，核心就靠三个系统调用：
1. **`epoll_create`**：在内核里建一棵**红黑树**（存放所有被监听的 Socket fd）和一个**就绪双向链表（rdlist）**。
2. **`epoll_ctl`**：有新连接进来就往内核红黑树里插一个节点（`O(log n)`），并给它挂一个内核回调函数；**不用像 `select/poll` 那样每次循环把全部几万个 fd 从用户态重新拷贝到内核**。
3. **`epoll_wait`**：一旦网卡收到数据包触发硬件中断，内核回调会自动把对应就绪的 fd 放进**就绪链表**；`epoll_wait` 只需直接把就绪链表里**真正活跃的那几个连接**拷回用户态即可！哪怕服务器上挂着 10 万个空闲长连接、同一时刻只有 50 个在发消息，`epoll` 就只处理这 50 个，耗时和总连接数完全无关。

顺手点出 **LT（水平触发）vs ET（边缘触发）**：
- **LT（Level Triggered，默认模式，JDK NIO 采用）**：只要 Socket 缓冲区里还有没读完的数据，下次 `epoll_wait` 就会反复提醒你，写起来不容易漏数据。
- **ET（Edge Triggered，Netty 原生 Epoll 模块支持）**：只在缓冲区从“无数据”变成“有数据”的那一瞬间通知一次，逼着应用代码必须配非阻塞循环一次性把缓冲区读空，好处是大幅减少 `epoll_wait` 唤醒次数，极端高并发下更省 CPU。

### Java 工程里怎么回答这类题

> 💡 **Q：项目里如果面试官问你 NIO 和 Netty 的实际工程价值，怎么收口才像有实战经验？**

> 📝 别光背概念，把**“线程模型怎么分工”**和**“高并发下怎么避坑”**一并说出来：
> - **本质价值**：用极少的 IO 线程支撑海量并发连接（特别是长连接推送、网关、IM、RPC 通信），把原本浪费在“万个线程空等网络”的栈内存和上下文切换省下来。
> - **Netty 主从 Reactor 最佳实践**：`BossGroup` 线程组只干一件事——`accept` 接收新连接；连上后立刻把 Socket 注册给 `WorkerGroup` 线程组，由多个 `EventLoop` 各自绑一个 `Selector` 专心处理网络读写与编解码；**千万不能在 `EventLoop` IO 线程里直接查数据库或调慢 RPC**，耗时业务逻辑一定要丢给独立的业务线程池，否则一条慢查询会把挂在同一个 `EventLoop` 上的几千个连接全堵死。
> - **顺手带一嘴零拷贝（Zero-Copy）**：做大文件传输或像 Kafka 写磁盘发网络时，Java NIO 提供的 `FileChannel.transferTo()` 底层对应 Linux 的 `sendfile` 系统调用，数据直接从内核 Page Cache 经过 DMA 送进网卡缓冲区，跳过用户态内存来回拷贝，吞吐直接翻倍。

## 10 JDK新特性

面试官问 JDK 新特性，从来不是考你背发版日志，而是看三件事：**你能不能说出每个关键版本解决了什么痛点？日常开发里踩过哪些隐形坑？以及对最新 LTS 版本 JDK 21 的核心杀手锏（虚拟线程）理不理解底层原理？**

### JDK5 到 JDK8 的核心变化

> 💡 **Q：从 JDK 5、JDK 8 一路演进到 JDK 17、JDK 21，哪些新特性最值得讲？**

> 📝 先抓住两条最核心的演进脉络：
> - **JDK 5（现代 Java 语法定型）**：引入**泛型、注解、枚举、自动装拆箱、JUC 并发包**。泛型撑起了类型安全，注解直接催生了 Spring Boot 这种声明式框架生态，JUC 则奠定了 Java 高并发的底座。
> - **JDK 8（函数式编程与生产力跃迁，国内最经典 LTS）**：引入 **Lambda 表达式、Stream 流、Optional、`CompletableFuture`、新日期时间 API（`java.time`，彻底替换线程不安全的 `SimpleDateFormat`）**，以及底层用**元空间（Metaspace）**替代永久代。
> - **JDK 11 → JDK 17 → JDK 21（云原生低延迟与轻量并发）**：
>   - **JDK 11（LTS）**：紧凑字符串（JDK 9 引入，大幅省内存）、`var` 局部变量推断（JDK 10）、原生 `HttpClient`、ZGC 进入视野。
>   - **JDK 17（LTS，Spring Boot 3 最低基线）**：`record` 不可变数据类、文本块（`"""` 写 SQL/JSON 神器）、`sealed` 密封类、`switch` 表达式增强、**模块化强封装**、ZGC 生产可用。
>   - **JDK 21（最新主流 LTS）**：**虚拟线程（Virtual Threads）正式转正**、分代 ZGC（亚毫秒级 STW）、`switch` 完整模式匹配、有序集合（Sequenced Collections）。

### Lambda 表达式

> 💡 **Q：什么是 Lambda 表达式？底层是不是语法糖直接编译成匿名内部类？**

> 📝 Lambda 本质上是针对**函数式接口（只有一个抽象方法的接口，如 `Runnable`、`Comparator`、`Function`）**的简洁实现方式，让你可以把“行为逻辑”当成参数传递，代码更聚焦“做什么”。

```java
list.sort((a, b) -> Integer.compare(a.getAge(), b.getAge()));
```

> 🔎 **追问1：Lambda 的底层是匿名内部类吗？它和匿名内部类有什么本质区别？**

**不是简单的匿名内部类语法糖！**
- 传统**匿名内部类**在编译期每写一个就会实打实生成一个独立的 `.class` 文件，启动加载和 Metaspace 占用都重。
- **Lambda** 在编译期并不会生成新类文件，而是把函数体编译成当前类的一个私有静态方法，并在调用处生成一条 **`invokedynamic`** 字节码指令；直到**运行期第一次执行**时，才由 `LambdaMetafactory` 动态生成实现类并缓存复用。因此启动更快、类加载负担更轻，且未来 JVM 升级可以持续优化它的实现方式。

> 🔎 **追问2：为什么 Lambda 表达式里引用的外部局部变量必须是 `final` 或 `effectively final`（事实不可变）？**

因为局部变量的生命周期绑在当前方法的**栈帧**上，方法一返回栈帧就销毁了；而 Lambda 对象可能被提交到线程池里延迟执行。Java 采用了**值捕获（拷贝一份副本塞进 Lambda 对象）**来规避悬空引用——如果允许外部或 Lambda 内部继续修改这个变量，栈上的原变量和 Lambda 里的副本值就会分裂不一致，干脆在编译期直接禁止修改。

### Stream 流

> 💡 **Q：Stream 流的核心优势是什么？使用中容易踩哪些坑？**

> 📝 Stream 把集合处理从繁琐的命令式循环升级成了**声明式流水线**，核心特征是**不修改原集合**、**一次性消费（消费完不能复用）**和**惰性求值**：像 `filter`、`map`、`sorted` 这类中间操作只是在记录流水线步骤，并不会立刻遍历数据；直到调用 `collect`、`count`、`forEach` 这类终结操作时，才触发一次融合遍历，把多个逻辑压在同一趟循环里完成。

```java
List<String> names = users.stream()
        .filter(user -> user.getAge() > 18)
        .map(User::getName)
        .sorted()
        .collect(Collectors.toList());
```

> 🔎 **追问1：Stream 一定比 `for` 循环快吗？`parallelStream()` 并行流为什么在后端接口里要慎用？**

**简单遍历里，Stream 通常并不会比普通 `for` 循环更快**，甚至因为要创建流水线对象、拆装箱（除非用 `IntStream`）会略有开销；它的真正价值在于**可读性高、组合逻辑清晰**，极端热点路径还是要看压测数据。

至于 **`parallelStream()`**，是线上极其容易踩的大雷：**整个 JVM 里所有 `parallelStream()` 默认共用同一套全局公共线程池 `ForkJoinPool.commonPool()`（默认线程数等于 CPU 核数 - 1）**！如果你在一个并发接口里用 `parallelStream()` 去做查数据库、调 RPC 等阻塞 IO 操作，很快就会把全局公共池的几条线程全堵死，连带着同进程里所有用到默认公共池的 `CompletableFuture` 和其他业务接口集体卡死！真要做并发 IO，老老实实用**自定义隔离线程池**配合 `CompletableFuture`。

### Optional

> 💡 **Q：`Optional` 是干什么的？`orElse` 和 `orElseGet` 的经典坑知道吗？**

> 📝 `Optional` 是一个显式表达“值可能为空”的容器类，核心意义是把隐式的 `null` 风险提到方法签名和类型系统层面，强迫调用方显式处理空值分支，告别层层嵌套的判空金字塔。

```java
String city = Optional.ofNullable(user)
        .map(User::getAddress)
        .map(Address::getCity)
        .orElse("默认城市");
```

> 🔎 **追问1：`orElse()` 和 `orElseGet()` 有什么坑？为什么不要拿 `Optional` 当实体类字段？**

- **`orElse(defaultVal)` vs `orElseGet(() -> createDefault())` 的大坑**：`orElse` 的参数是**立刻求值（Eager）**的——哪怕 `Optional` 里明明有值，括号里的方法照样会被先执行一遍！如果你写了 `opt.orElse(queryFromDb())`，每次都会白白多打一次数据库查询甚至产生写副作用；只要兜底值涉及对象创建、计算或 IO，**必须用懒加载的 `orElseGet`**。
- **不推荐当实体类字段或方法入参**：`Optional` 压根没实现 `Serializable`，拿它当 POJO 字段或 RPC/JSON 传输字段会破坏序列化兼容性、平添一层包装对象开销；它最标准的定位就是**方法返回值**。

### JDK21 的虚拟线程

> 💡 **Q：JDK 21 的虚拟线程（Virtual Thread）底层是怎么工作的？为什么能轻松开几十万个还不卡？**

> 📝 传统 Java **平台线程（Platform Thread）**和操作系统内核线程是 **1:1 映射**的：每建一个线程默认要吃掉约 1MB 栈内存，内核态切换成本高，一台普通服务器开几千个线程就到头了。
>
> **JDK 21 的虚拟线程**是由 JVM 在用户态自己调度的超轻量级线程，底层采用 **M:N 挂载模型**：把**几十万甚至上百万个虚拟线程（M）**，复用到数量约等于 CPU 核心数的少量**载体平台线程（Carrier Thread，N，默认由 FIFO 模式的 `ForkJoinPool` 承载）**上运行。
>
> **核心魔法是“遇到阻塞自动卸载（Mount / Unmount）”**：
> 1. 虚拟线程正常执行代码时，被**挂载（mount）**到某条载体线程上跑；
> 2. 一旦遇到被 JDK 改造过的阻塞操作（网络 Socket 读写、JDBC 查库、HTTP 调用、`Thread.sleep`、`ReentrantLock.lock`），JVM 会借助底层的 **Continuation** 机制，瞬间把虚拟线程当前小小的调用栈帧拍成快照存进 Java 堆内存里，然后把虚拟线程从载体线程上**卸载（unmount）**下来；
> 3. 这条宝贵的操作系统载体线程丝毫不会闲着，立刻切去挂载并执行别的就绪虚拟线程；
> 4. 等底层 `epoll` 收到网络回包唤醒它时，JVM 再把它重新挂载到任意空闲载体线程上恢复栈帧继续往下跑。
>
> 它带来的革命性工程收益是：**用最简单直白的同步阻塞写法（一请求一线程，堆栈日志清晰、好排查），直接跑出媲美 WebFlux / Reactive 异步编程的高并发吞吐！**

> 🔎 **追问1：JDK 21 用虚拟线程最大的坑是什么？（载体线程钉死 Pinning，以及 JDK 24 的演进）**

这是面试官考察你“真研究过还是只听过名字”的分水岭：**载体线程钉死（Pinning）**！

在 **JDK 21** 里，如果虚拟线程在进入 **`synchronized` 代码块/方法**内部（或者在 JNI Native 方法内部）发生了阻塞 IO（比如在 `synchronized` 方法里调数据库或发 HTTP 请求），JVM 当时还无法安全把监视器锁状态和栈帧一起卸载到堆里，虚拟线程就会被死死**“钉”在当前载体线程上**，导致操作系统线程跟着一起阻塞！假如机器只有 8 核（8 个载体线程），高并发下只要 8 个请求同时卡进同一个 `synchronized` 阻塞段，整个 JVM 的载体线程池直接耗尽假死。

**排查与应对三连答**：
1. **排查**：启动时加参数 `-Djdk.tracePinnedThreads=full`（或 `short`），一旦发生钉死立刻打印精确堆栈。
2. **JDK 21 工程解法**：把包含 IO 阻塞的同步临界区，从 `synchronized` 替换成 **`ReentrantLock`**（`ReentrantLock` 底层走 `LockSupport.park()`，虚拟线程遇到它可以正常卸载，完全不钉死载体线程！）。
3. **前沿版本加分项**：从 **JDK 24（JEP 491）** 开始，JVM 底层已经重构了监视器实现，彻底解除了 `synchronized` 导致的虚拟线程钉死问题！

> 🔎 **追问2：虚拟线程能加速 CPU 密集型任务吗？使用它还有哪些工程注意事项？**

**绝对不会加速 CPU 密集型任务！** 算力的物理天花板是 CPU 核心数。纯计算任务（如加密、音视频转码、复杂数学计算）全程不阻塞，根本不会触发卸载让出载体线程，开十万个虚拟线程反而徒增 JVM 调度开销；CPU 密集型任务依然老老实实用定长平台线程池（线程数约等于 CPU 核数）。

再补两个实战必答的避坑原则：
- **千万不要池化虚拟线程**：以前用线程池是因为创建平台线程太贵；虚拟线程创建只需微秒级、初始仅几百字节，官方规范是**每任务建一个新的、用完即丢**（`Executors.newVirtualThreadPerTaskExecutor()`）。如果要保护下游数据库避免并发打挂，应该用 **`Semaphore`（信号量）** 限流，而不是拿线程池去卡虚拟线程个数。
- **警惕 `ThreadLocal` 内存爆炸**：传统平台线程只有几百个，每个挂一个大缓存对象没感觉；虚拟线程开到几十万个时，如果每个都往 `ThreadLocal` 里塞重对象（比如字节缓冲区、解析器），堆内存很快就会 OOM。JDK 21+ 推荐改用 **`ScopedValue`**（不可变、严格绑定调用作用域、退出即自动回收）替代 `ThreadLocal`。
