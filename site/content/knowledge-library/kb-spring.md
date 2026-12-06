# Spring

> **面试导读**：这篇讲义和高频榜分工明确——高频榜帮你 2 分钟把主干答稳，这里专门把**请求链路全貌、IoC 生命周期与三级缓存反证推导、AOP 代理底层与失效全清单、`@Configuration` Full/Lite 差异、声明式事务传播死锁与长事务拆分、以及 Spring Boot 自动装配延迟导入与 ASM 预筛源码机制**彻底讲透。面试火力高度集中在 **02 SpringIOC**、**03 SpringAOP**、**05 Spring事务** 和 **06 Spring自动装配**，全程按真实面试问答与连续追问节奏编排，帮你从“能背定义”跃迁到“经得起源码级与生产故障级深挖”。

## 本篇包含

01. SpringMVC
02. SpringIOC
03. SpringAOP
04. Spring常见注解
05. Spring事务
06. Spring自动装配

## 01 SpringMVC

Spring MVC 在后端面试中虽然不像 IoC、事务和自动装配那样动辄追问四五轮，但它是排查接口 400/404/415、鉴权链路顺序、参数绑定和全局异常兜底的根基。答好这一章的关键是：**把前端控制器调度链路、三大拦截层次（Filter / Interceptor / AOP）以及全局异常处理边界一次讲透。**

### Spring MVC 的核心组件

> 💡 **面试官：Spring MVC 有哪些核心组件？它们各自负责什么？**

Spring MVC 的本质是**“前端控制器统一调度 + 高度可插拔的策略组件链”**，所有组件都围绕 `DispatcherServlet` 协同工作：

| 核心组件 | 典型实现类 | 核心职责 |
| - | - | - |
| `DispatcherServlet` | `DispatcherServlet` | 前端总控调度中心，接管匹配路径的所有 HTTP 请求，串联整个请求处理生命周期 |
| `HandlerMapping` | `RequestMappingHandlerMapping` | 路由映射器，根据请求 URL、HTTP Method、Header 等定位目标 `HandlerMethod` 及匹配的拦截器，组装成 `HandlerExecutionChain` |
| `HandlerAdapter` | `RequestMappingHandlerAdapter` | 处理器适配器（适配器模式），屏蔽不同风格 Handler 的调用差异，负责参数解析、数据绑定、校验、反射执行 Controller 和返回值处理 |
| `HandlerInterceptor` | 自定义拦截器 | Spring MVC 级拦截器，在目标方法前后和视图渲染后织入登录鉴权、链路日志、ThreadLocal 清理等逻辑 |
| `HttpMessageConverter` | `MappingJackson2HttpMessageConverter` | HTTP 报文与 Java 对象的双向编解码器，前后端分离场景下把 JSON 请求体反序列化为 DTO、把返回值序列化为 JSON 响应 |
| `HandlerExceptionResolver` | `ExceptionHandlerExceptionResolver` | 异常解析器，捕获请求处理阶段抛出的异常并交由 `@RestControllerAdvice` / `@ExceptionHandler` 统一转换输出 |
| `ViewResolver` | `ThymeleafViewResolver` | 视图解析器，仅在服务端渲染（SSR）返回逻辑视图名时将视图名解析为具体模板；纯 REST JSON 接口通常跳过此步 |

> 🔎 **追问：为什么中间非要多设计一层 `HandlerAdapter`，`DispatcherServlet` 直接调 Controller 不行吗？**

因为 Spring MVC 历史和扩展生态里，处理器（Handler）并不只有 `@RequestMapping` 这一种形态——它还支持实现 `HttpRequestHandler`（静态资源处理器）、老式 `Controller` 接口、以及函数式路由 `RouterFunction` 等多种类型。如果没有 `HandlerAdapter`，`DispatcherServlet` 里就得写满 `if (handler instanceof ...)` 的硬编码分支，彻底违背开闭原则。引入适配器模式后，每种 Handler 只需注册对应的 `HandlerAdapter`，调度主干完全稳定，同时把复杂的参数解析（`HandlerMethodArgumentResolver`）与返回值处理（`HandlerMethodReturnValueHandler`）也都收拢在适配器内部完成。

### Spring MVC 的执行流程

> 💡 **面试官：一个 HTTP 请求打到 Spring Boot 应用里，经过 Spring MVC 完整是怎么流转返回的？**

在前后端分离（REST JSON）作为主流的今天，面试里不要只背老式 JSP 时代的“返回 `ModelAndView` → `ViewResolver` 渲染”，要把**现代 `DispatcherServlet.doDispatch()` 的完整执行链路**讲清楚：

```mermaid
flowchart TD
    A["HTTP 请求到达 Tomcat"] --> B["Servlet Filter 链前置逻辑"]
    B --> C["DispatcherServlet.doDispatch()"]
    C --> D["HandlerMapping 查找 HandlerExecutionChain"]
    D --> E["HandlerAdapter 匹配对应适配器"]
    E --> F["HandlerInterceptor.preHandle() 正序执行"]
    F -->|任一返回 false| J["逆序触发已通过拦截器的 afterCompletion()"]
    F -->|全部放行| G["ArgumentResolver + HttpMessageConverter 解析参数并校验"]
    G --> H["反射执行目标 Controller 方法"]
    H --> I["ReturnValueHandler + HttpMessageConverter 写出 JSON 响应"]
    I --> K["HandlerInterceptor.postHandle() 逆序执行"]
    K --> L["异常时交由 HandlerExceptionResolver 兜底"]
    L --> M["HandlerInterceptor.afterCompletion() 逆序清理资源"]
    M --> N["Servlet Filter 链后置逻辑并返回响应"]
```

核心步骤拆解如下：
1. **请求接收与多部分检查**：请求先穿过 Servlet 容器的 `Filter` 链，进入 `DispatcherServlet.doDispatch()`；如果是文件上传（`multipart/form-data`），先通过 `MultipartResolver` 包装请求。
2. **查找处理器链**：遍历所有 `HandlerMapping`（注解开发走 `RequestMappingHandlerMapping`），返回一个 **`HandlerExecutionChain`**，里面打包了目标 `HandlerMethod` 和本次路径命中的所有 `HandlerInterceptor`。
3. **匹配适配器**：遍历 `HandlerAdapter` 列表，找到支持 `HandlerMethod` 的 `RequestMappingHandlerAdapter`。
4. **拦截器前置放行**：正序调用 `HandlerInterceptor.preHandle()`。如果某个拦截器返回 `false`，直接短路中断，并**只对前面已经返回 `true` 的拦截器**逆序调用 `afterCompletion()`。
5. **参数绑定与调用目标方法**：`RequestMappingHandlerAdapter` 内部先调 `HandlerMethodArgumentResolver`（结合 `WebDataBinder` 做类型转换、`@Valid`/`@Validated` 参数校验，以及 `HttpMessageConverter` 读体），再用反射调用目标 Controller 方法。
6. **返回值写回响应**：若方法或类标了 `@ResponseBody` / `@RestController`，`RequestResponseBodyMethodProcessor` 直接调 `HttpMessageConverter.write()` 把对象写成 JSON 刷入 `HttpServletResponse`，并将请求标记为已处理，**返回 `null` 的 `ModelAndView`（直接跳过 `ViewResolver`）**；只有传统模板渲染场景才会返回非空 `ModelAndView` 交由 `ViewResolver` 渲染页面。
7. **拦截器后置与收尾**：若方法正常返回，逆序执行 `postHandle()`（注意：**Controller 抛异常时 `postHandle()` 不会执行**）；若有异常则交给 `HandlerExceptionResolver` 链处理；无论正常还是异常，最终都会逆序执行已通过拦截器的 `afterCompletion()`，保证资源清理不漏。

### `@RequestBody` 的底层依赖

> 💡 **面试官：`@RequestBody` 为什么能把 HTTP 请求体里的 JSON 自动变成 Java 对象？如果前端漏传了 `Content-Type` 会怎样？**

`@RequestBody` 底层靠的是 **`HandlerMethodArgumentResolver`（具体实现类是 `RequestResponseBodyMethodProcessor`）+ `HttpMessageConverter` 体系**协同完成：

1. 当适配器解析 Controller 参数发现 `@RequestBody` 注解时，交由 `RequestResponseBodyMethodProcessor.resolveArgument()` 处理。
2. 它会读取请求头里的 `Content-Type`（例如 `application/json`）和目标参数 Java 类型，去遍历容器中注册的 `HttpMessageConverter` 列表，调用每个转换器的 `canRead(targetType, mediaType)`。
3. Spring Boot Web 起步依赖默认引入了 Jackson，因此会自动命中 `MappingJackson2HttpMessageConverter`，由其内部的 `ObjectMapper` 读取 `HttpServletRequest.getInputStream()`，将字节流反序列化成目标 Java 对象。
4. 反序列化完成后，如果参数上还同时标了 `@Valid` 或 `@Validated`，紧接着触发 `WebDataBinder` 校验，校验不通过抛出 `MethodArgumentNotValidException`。

> 🔎 **追问：有两个线上高频坑——为什么同一个方法不能写两个 `@RequestBody`？为什么前端传 JSON 却报 `415 Unsupported Media Type`？**

- **不能写两个 `@RequestBody`**：HTTP 请求体底层是 `HttpServletRequest.getInputStream()` 单向流，读完一次指针就到末尾了，再读第二次会直接抛出 `HttpMessageNotReadableException`。需要多组数据时，应封装成一个聚合 DTO 对象；如果确实要在 Filter/Interceptor 中提前读取日志，必须用 `ContentCachingRequestWrapper` 或自定义可重复读的 `HttpServletRequestWrapper` 缓存字节数组。
- **报 `415 Unsupported Media Type`**：几乎都是客户端请求头的 `Content-Type` 没设成 `application/json`（比如用了默认的 `text/plain` 或 `application/x-www-form-urlencoded`），导致遍历完所有 `HttpMessageConverter` 都没人能 `canRead`，Spring MVC 直接抛出 `HttpMediaTypeNotSupportedException` 返回 415。

### Filter、Interceptor 与 AOP 的区别和执行顺序

> 💡 **面试官：项目里要做登录校验、接口耗时监控和统一脱敏，Filter、Interceptor 和 Spring AOP 到底有什么区别？它们执行顺序是怎样的？**

这是 Spring MVC 面试最能考出工程架构感的题目。三者处在**完全不同的容器层级**，执行时像剥洋葱一样层层嵌套：

```mermaid
flowchart LR
    A["Filter 前置"] --> B["Interceptor.preHandle"]
    B --> C["AOP @Around 前 / @Before"]
    C --> D["Controller / Service 方法"]
    D --> E["AOP @AfterReturning / @Around 后"]
    E --> F["Interceptor.postHandle / afterCompletion"]
    F --> G["Filter 后置"]
```

| 对比维度 | Servlet `Filter` | Spring MVC `HandlerInterceptor` | Spring `AOP` |
| - | - | - | - |
| 所属规范 / 容器 | Servlet 规范（Tomcat 等容器管理） | Spring MVC（归属 Web 容器） | Spring IoC（基于动态代理） |
| 生效范围 | 拦截进入容器的**所有 HTTP 请求**（含静态资源、404、甚至不经过 `DispatcherServlet` 的请求） | 仅拦截经由 `DispatcherServlet` 分发的 Spring MVC 请求 | 可拦截**任意 Spring Bean 的方法**（Controller、Service、DAO 均可） |
| 能拿到什么上下文 | 只能拿到原始 `HttpServletRequest` / `HttpServletResponse` | 既能拿请求响应，还能拿到 **`HandlerMethod`**（可读取 Controller 方法上的自定义注解） | 能直接拿到**反序列化后的精确 Java 入参对象、目标对象与返回值** |
| 依赖注入 | 传统需借助工具，Spring Boot 下注册为 Bean 后可注入 | 原生支持注入 Spring Bean | 原生支持注入 Spring Bean |
| 异常能否被 `@RestControllerAdvice` 捕获 | **不能**（执行在 `DispatcherServlet` 之外） | **能**（在 `doDispatch` 内部） | **能**（若切在 Controller/Service 链路内） |

**生产选型口诀**：
- **最外层基础设施能力用 `Filter`**：全局字符编码、CORS 跨域、TraceId 生成与 MDC 清理、请求体缓存包装、安全网关鉴权（如 Spring Security 的 `FilterChainProxy`）。
- **Web 路由与接口级横切逻辑用 `Interceptor`**：基于注解的登录态校验（`@RequireLogin`）、按接口粒度的灰度路由与限流、用户上下文写入 `ThreadLocal`（并在 `afterCompletion` 中兜底 `remove()`）。
- **面向业务方法入参与结果的能力用 `AOP`**：精细到方法参数的操作审计日志（记录“谁改了哪个订单 ID”）、声明式事务、分布式锁、方法级缓存与幂等校验。

### `@RestControllerAdvice` 全局异常处理与统一返回

> 💡 **面试官：Spring MVC 里 `@RestControllerAdvice` 全局异常处理底层怎么生效？哪些异常它是拦不到的？**

`@RestControllerAdvice` 本质上是 `@ControllerAdvice` + `@ResponseBody` 的组合注解。容器启动时，`ExceptionHandlerExceptionResolver` 会扫描所有带 `@ControllerAdvice` 的 Bean，将其中的 `@ExceptionHandler` 方法注册到全局异常处理器缓存里。当 `DispatcherServlet.doDispatch()` 执行过程抛出异常时：

1. 优先在当前抛出异常的 Controller 内部找 `@ExceptionHandler`；
2. 找不到再遍历全局 `@RestControllerAdvice`（按 `@Order` 排序）；
3. 若同一个切面匹配多个父类异常（如同时定义了 `RuntimeException` 和 `Exception`），由 `ExceptionDepthComparator` 选择**继承层级最精确（距离抛出异常最近）**的处理器；
4. 将返回的统一响应体（如 `Result.fail(code, msg)`）经 `HttpMessageConverter` 序列化为 JSON 返回。

```java
@RestControllerAdvice
public class GlobalExceptionHandler {

    // 1. 业务自定义异常：明确提示错误码，记录 WARN 避免告警噪音
    @ExceptionHandler(BizException.class)
    public Result<Void> handleBiz(BizException e) {
        return Result.fail(e.getCode(), e.getMessage());
    }

    // 2. @RequestBody 参数校验异常
    @ExceptionHandler(MethodArgumentNotValidException.class)
    public Result<Void> handleValid(MethodArgumentNotValidException e) {
        String msg = e.getBindingResult().getFieldErrors().stream()
                .map(err -> err.getField() + ": " + err.getDefaultMessage())
                .findFirst().orElse("参数校验失败");
        return Result.fail(400, msg);
    }

    // 3. 兜底系统异常：屏蔽内部堆栈细节，记录 ERROR 告警
    @ExceptionHandler(Exception.class)
    public Result<Void> handleUnknown(Exception e) {
        return Result.fail(500, "系统繁忙，请稍后重试");
    }
}
```

> 🔎 **追问：`@RestControllerAdvice` 有哪些拦不到的“盲区”？用 `ResponseBodyAdvice` 做统一包装时有什么经典坑？**

- **拦不到的两类盲区**：
  1. **Servlet Filter 层抛出的异常**（包括 Spring Security 认证过滤器异常）：还没进入 `DispatcherServlet`，异常会直接落回容器转发给 `/error`（由 `BasicErrorController` 兜底）。若想复用 `@RestControllerAdvice`，可在 Filter 的 `catch` 中注入 `HandlerExceptionResolver` 手动调用 `resolveException(request, response, null, e)` 转发进去。
  2. **旧版本 404 路径不存在**：Spring Boot 3.2 之前默认找不到 Handler 会交给静态资源处理返回 404 而非抛异常（需开启 `throw-exception-if-no-handler-found` 并关闭默认静态映射）；Spring Boot 3.2 起静态资源找不到会直接抛出 `NoResourceFoundException`，已经能被 `@ExceptionHandler(NoResourceFoundException.class)` 直接捕获。
- **`ResponseBodyAdvice` 包装 `String` 返回值的经典坑**：如果用 `ResponseBodyAdvice` 自动把所有 Controller 返回值包成 `Result<T>`，一旦某个接口返回类型是 `String`，Spring MVC 优先匹配的是 `StringHttpMessageConverter`，你把返回值改成了 `Result` 对象塞回去，转换器强转 `(String) body` 会直接爆 `ClassCastException`！解决办法要么在 `beforeBodyWrite` 里判断 `body instanceof String` 手动用 `ObjectMapper` 序列化成 JSON 字符串返回，要么把 `MappingJackson2HttpMessageConverter` 调整到转换器列表首位。

## 02 SpringIOC

Spring IoC 是整个 Spring 体系的底座。高频榜通常会让你背“什么是 IoC、生命周期哪四步、三级缓存叫什么名字”，而在深度面试里，面试官真正要追杀的是：**生命周期中每个扩展点精确发生在哪一步、三级缓存为什么少一层都不行（反证法）、构造器循环依赖为什么无解、以及单例 Bean 的线程安全与原型注入陷阱。**

### 什么是IOC

> 💡 **面试官：怎么从架构和底层机制去解释什么是 IoC？它和 DI 到底是什么关系？**

**IoC（Inversion of Control，控制反转）**是一种解耦的设计思想，反转的是**“对象的创建权、装配权以及整个生命周期的管理权”**。在没有 IoC 容器的传统代码里，上层业务类 `OrderService` 想要调用 `OrderDao`，必须自己 `new MySqlOrderDao()`，对象之间是硬编码强耦合的，换实现或做单元测试打 Mock 都得改源码。引入 IoC 后，业务类只需声明“我需要一个 `OrderDao` 接口”，把实例化、组装依赖、销毁的权力全部反转交给 Spring 容器统一掌管。

**DI（Dependency Injection，依赖注入）**则是实现 IoC 思想最主流的落地手段——容器在运行期通过构造器、Setter 或字段反射，把依赖对象动态塞进目标 Bean 里（与之并列的另一种 IoC 实现方式是 DL 依赖查找，例如直接调 `context.getBean(...)`，侵入性更强）。

**一句话区分**：IoC 是目标与设计原则（控制权反转给容器），DI 是具体装配手段（容器替你注入依赖）；落到 Spring 里，它的核心数据流是 **配置/注解扫描 → 解析成统一元数据 `BeanDefinition` → 注册进 `BeanFactory` → 按生命周期实例化、装配并暴露给业务方**。

### Spring IOC容器的实现

> 💡 **面试官：Spring IoC 容器底层有哪些核心接口？`BeanFactory` 和 `ApplicationContext` 区别是什么？`BeanFactory` 和 `FactoryBean` 又经常被问混，怎么区分？**

Spring IoC 容器是一个清晰的层级设计，底层真正干活的默认实现类是 **`DefaultListableBeanFactory`**，而我们日常打交道最多的是它的增强门面 **`ApplicationContext`**（如 Spring Boot Web 下的 `AnnotationConfigServletWebServerApplicationContext`）。

| 对比维度 | `BeanFactory` | `ApplicationContext` |
| - | - | - |
| 接口定位 | 最底层、最基础的 IoC 容器顶层接口 | 继承 `BeanFactory` 的企业级高级容器接口 |
| Bean 初始化时机 | **懒加载**：只有显式调 `getBean()` 时才触发实例化，启动快但配置错误暴露晚 | **启动预加载**：`refresh()` 阶段提前实例化所有非懒加载（non-lazy）单例 Bean，启动期即可暴露依赖缺失问题 |
| 扩展点自动装配 | 需要手动编码注册 `BeanPostProcessor`、`BeanFactoryPostProcessor` | `refresh()` 阶段自动扫描、排序并注册所有后置处理器 |
| 企业级增强能力 | 无 | 集成事件发布（`ApplicationEventPublisher`）、国际化（`MessageSource`）、统一资源加载（`ResourcePatternResolver`）、`Environment` 配置体系 |

> 🔎 **追问：`BeanFactory` 和 `FactoryBean` 名字只差倒过来，底层到底有什么区别？**

- **`BeanFactory` 是容器（生产并管理所有 Bean 的工厂）**，它定义了 `getBean()`、`containsBean()` 等容器规范。
- **`FactoryBean<T>` 本身是一个特殊的 Bean**，它用来**定制复杂对象的创建逻辑**（本质是工厂方法模式）。当你向容器注册一个实现了 `FactoryBean<T>` 的类（比如 `MyBatis` 的 `MapperFactoryBean`，负责生成 Mapper 动态代理接口）：
  - 调用 `context.getBean("userMapper")` 时，容器返回的**不是 `MapperFactoryBean` 本身**，而是它内部 `getObject()` 方法产出的那个复杂代理对象；
  - 只有加前缀 **`&`** 调用 `context.getBean("&userMapper")` 时，才会拿到 `FactoryBean` 实例本身！

> 🔎 **追问：`ApplicationContext.refresh()` 容器刷新大概干了哪些关键的事？（不用背 12 个方法名，讲清主干阶段）**

面试里按**四个主干阶段**讲清楚最显功底：
1. **准备环境与加载元数据**：准备 `Environment`、创建/获取 `DefaultListableBeanFactory`、加载启动类及基础 `BeanDefinition`。
2. **解析配置并扩展 `BeanDefinition`（`invokeBeanFactoryPostProcessors`）**：这是最关键的一步！核心处理器 **`ConfigurationClassPostProcessor`** 会在这里执行，递归解析 `@Configuration`、`@ComponentScan`、`@Bean`、`@Import`（包括 Spring Boot 自动装配），把所有待创建 Bean 的图纸（`BeanDefinition`）全部注册进容器。
3. **注册所有 `BeanPostProcessor`（`registerBeanPostProcessors`）**：提前实例化并按 `PriorityOrdered` → `Ordered` → 普通顺序注册好所有 Bean 后置处理器（如处理 `@Autowired` 的处理器、处理 AOP 代理的 `AnnotationAwareAspectJAutoProxyCreator`），等后面创建业务 Bean 时随时拦截。
4. **批量创建单例 Bean 并完成启动（`finishBeanFactoryInitialization` + `finishRefresh`）**：遍历所有非抽象、非懒加载的单例 `BeanDefinition`，调用 `getBean()` 走完完整 Bean 生命周期存入一级缓存；Spring Boot 还会在此前后通过 `onRefresh()` 创建并启动内嵌 Tomcat，最后广播 `ContextRefreshedEvent` 宣告就绪。

### Bean的生命周期

> 💡 **面试官：把 Spring Bean 从创建到销毁的完整生命周期细讲一遍，特别是 `@Autowired`、`@PostConstruct` 和 AOP 代理分别发生在哪一步？**

高频榜里记“实例化 → 属性填充 → 初始化 → 销毁”四个大段是入门，但面试官深挖时会专门卡**后置处理器和扩展点的精确执行顺序**（尤其是老资料常把 `@Autowired` 误说成在 `postProcessBeforeInitialization` 执行，**这是错的**）。对照 `AbstractAutowireCapableBeanFactory.doCreateBean()` 源码，精确链路如下：

```mermaid
flowchart TD
    A["1. 解析并注册 BeanDefinition"] --> B["2. 实例化 createBeanInstance() (反射调构造器)"]
    B --> C["3. MergedBeanDefinitionPostProcessor 收集 @Autowired/@PostConstruct 元数据"]
    C --> D["4. 单例早期曝光: 将 ObjectFactory 放入三级缓存"]
    D --> E["5. 属性填充 populateBean(): InstantiationAwareBeanPostProcessor.postProcessProperties() 处理 @Autowired/@Resource/@Value"]
    E --> F["6. Aware 回调: BeanNameAware -> BeanClassLoaderAware -> BeanFactoryAware"]
    F --> G["7. BeanPostProcessor.postProcessBeforeInitialization(): ApplicationContextAware + @PostConstruct"]
    G --> H["8. 初始化执行: InitializingBean.afterPropertiesSet() -> 自定义 init-method"]
    H --> I["9. BeanPostProcessor.postProcessAfterInitialization(): AbstractAutoProxyCreator 生成 AOP 动态代理"]
    I --> J["10. 放入一级缓存 singletonObjects，对外提供服务"]
    J --> K["11. 容器关闭销毁: @PreDestroy -> DisposableBean.destroy() -> 自定义 destroy-method"]
```

核心细节拆解（面试官最爱核对的 5 个精确点位）：
1. **实例化前短路机会**：真正 `new` 之前，Spring 会先调 `InstantiationAwareBeanPostProcessor.postProcessBeforeInstantiation()`，如果直接返回一个自定义对象（极少使用），会跳过后续常规创建流程。
2. **实例化（`createBeanInstance`）**：根据推断出的构造器通过反射（或 CGLIB）创建出**原始未填充属性的“半成品”对象**；随后如果是允许循环依赖的单例，立刻把包装了它的 `ObjectFactory` 放进三级缓存。
3. **属性填充（`populateBean`）**：这里才是依赖注入真正发生的地方！由 `InstantiationAwareBeanPostProcessor.postProcessProperties()` 完成：
   - **`AutowiredAnnotationBeanPostProcessor`** 解析并反射注入 `@Autowired` 和 `@Value`；
   - **`CommonAnnotationBeanPostProcessor`** 解析并注入 `@Resource`。
4. **初始化（`initializeBean`）的严格内部顺序**：
   - **第一批 `Aware` 回调**：`BeanNameAware` → `BeanClassLoaderAware` → `BeanFactoryAware`。
   - **`BeanPostProcessor.postProcessBeforeInitialization()`**：
     - `ApplicationContextAwareProcessor` 在这里回调 `EnvironmentAware`、`ApplicationContextAware` 等高级 Aware 接口；
     - `InitDestroyAnnotationBeanPostProcessor`（`CommonAnnotationBeanPostProcessor` 父类）在这里执行 **`@PostConstruct`** 标注的方法！
   - **Bean 自身初始化方法**：先调 `InitializingBean.afterPropertiesSet()`，再调 XML 或 `@Bean(initMethod = ...)` 指定的自定义 `init-method`。
   - **`BeanPostProcessor.postProcessAfterInitialization()`**：**常规情况下，AOP 动态代理就在这里诞生！** `AbstractAutoProxyCreator.wrapIfNecessary()` 判断当前 Bean 是否命中切点，若命中则创建 JDK 或 CGLIB 代理对象替换掉原始 Bean 返回。
5. **销毁阶段（仅针对容器管理的 `singleton` Bean）**：容器优雅关闭时，严格按 **`@PreDestroy` → `DisposableBean.destroy()` → 自定义 `destroy-method`** 的顺序释放连接池、线程池等资源。注意：**`prototype` 原型 Bean 在交付给调用方后，Spring 容器不再跟踪它，也不会触发销毁回调**。

> 🔎 **追问：`BeanFactoryPostProcessor` 和 `BeanPostProcessor` 到底有什么区别？**

- **`BeanFactoryPostProcessor` 操作的是“图纸（`BeanDefinition`）”**：在所有普通业务 Bean **实例化之前**执行，用来修改或增删 `BeanDefinition`（比如 `PropertySourcesPlaceholderConfigurer` 替换占位符、`ConfigurationClassPostProcessor` 解析配置类并注册新 Bean 定义）。
- **`BeanPostProcessor` 操作的是“实例（Bean Object）”**：在每个 Bean 实例化之后、初始化前后拦截加工（比如属性注入、Aware 注入、AOP 代理包装）。

> 🔎 **追问：如果在 `@PostConstruct` 方法里直接调用本类的 `@Transactional` 方法，事务会生效吗？**

**绝对不生效！** 两个原因叠加：第一，在 `@PostConstruct`（属于 `postProcessBeforeInitialization`）执行时，**AOP 代理对象压根还没创建**（代理是在后面的 `postProcessAfterInitialization` 才生成的）；第二，即便代理建好了，内部 `this` 调用也绕过了代理。如果启动期就需要走事务初始化数据，应该监听 `ContextRefreshedEvent` 或实现 `ApplicationRunner`，从容器拿到代理 Bean 再调用。

### 循环依赖问题

> 💡 **面试官：Spring 是怎么靠三级缓存解决循环依赖的？为什么必须是三级缓存——把三级缓存砍掉只留两级会怎样？把二级缓存砍掉只留一级和三级又会怎样？**

这是 Spring 面试的**皇冠题**，也是最能用**源码流程 + 反证法**直接把面试官讲服的题。

先看 `DefaultSingletonBeanRegistry` 里的三张核心 Map：
- **一级缓存 `singletonObjects`**（`ConcurrentHashMap`）：成品单例池，存放已经走完实例化、属性填充、初始化和代理包装的**完整单例 Bean**。
- **二级缓存 `earlySingletonObjects`**（`ConcurrentHashMap`）：半成品早期缓存，存放已经实例化（如果发生循环依赖且需要 AOP，这里存的就是**提前生成的 AOP 代理对象**），但尚未完成属性填充和初始化的 Bean。
- **三级缓存 `singletonFactories`**（`HashMap`）：单例工厂缓存，存放的是一个 **`ObjectFactory<?>` 函数式接口**（Lambda 表达式：`() -> getEarlyBeanReference(beanName, mbd, bean)`），用来在发生循环依赖的瞬间**按需生成早期引用（原始对象或提前代理对象）**。

#### 完整推演：当 A 依赖 B、B 依赖 A，且 A 上面加了 `@Transactional`（需要 AOP 代理）

```mermaid
flowchart TD
    A1["1. 创建 A: 实例化得到原始 rawA"] --> A2["2. 把 A 的工厂 lambda 放入三级缓存 singletonFactories"]
    A2 --> A3["3. 给 A 填充属性，发现需要 B -> 触发 getBean(B)"]
    A3 --> B1["4. 创建 B: 实例化 rawB，B 工厂放入三级缓存"]
    B1 --> B2["5. 给 B 填充属性，发现需要 A -> 触发 getBean(A)"]
    B2 --> B3["6. 查 L1 无 -> 查 L2 无 -> 命中 L3! 执行 ObjectFactory.getObject()"]
    B3 --> B4["7. 触发 AbstractAutoProxyCreator.getEarlyBeanReference(): 提前生成 proxyA，记录 A 已提前代理"]
    B4 --> B5["8. 把 proxyA 升级到二级缓存 L2，并从三级缓存 L3 移除 A"]
    B5 --> B6["9. B 拿到 proxyA 完成填充与初始化 -> B 放入一级缓存 L1"]
    B6 --> A4["10. A 拿到完整 B，完成自身初始化 (检测到已提前代理，跳过二次代理!)"]
    A4 --> A5["11. A 从 L2 取出最终暴露的 proxyA 放入 L1，清空 L2 -> A 和 B 里的引用完全一致!"]
```

走完第 7 步和第 10 步非常关键：
- 当 B 在第 7 步从三级缓存拿 A 时，触发了 `AbstractAutoProxyCreator.getEarlyBeanReference()`，它一边提前生成了 `proxyA`，一边把 `"a"` 记进了内部集合 `earlyProxyReferences`；
- 当第 10 步 A 继续往下走到 `postProcessAfterInitialization()` 时，`AbstractAutoProxyCreator` 先检查 `earlyProxyReferences.remove(cacheKey) != bean`，发现 A 刚才已经提前代理过了，就**不再重复创建第二个代理**；
- 最后 `doCreateBean()` 再查一次二级缓存，把 `proxyA` 作为最终 Bean 放入一级缓存。于是容器里和 B 持有的都是**同一个 `proxyA`**！

#### 面试必杀：双重反证法（为什么不多不少正好三级？）

1. **反证一：如果砍掉三级缓存，只保留 L1 + L2，会发生什么？**
   只保留 L1 + L2 的话，A 刚实例化完就必须立刻决定往 L2 里放什么对象，此时陷入两难死局：
   - **选法 A（放原始 `rawA` 进 L2）**：B 注入了 `rawA`，可 A 初始化完毕后在 `postProcessAfterInitialization` 生成了 `proxyA`！结果容器里是 `proxyA`，B 手里拿着 `rawA`——一方面 B 调 A 的方法事务/AOP 全失效，另一方面 Spring 在 `doCreateBean` 末尾会校验暴露出去的对象和当前 Bean 是否一致，发现被替换了直接抛出 **`BeanCurrentlyInCreationException`** 报错启动失败！
   - **选法 B（不管三七二十一，所有 Bean 刚实例化完就在放 L2 前全部提前生成 AOP 代理）**：确实能避免循环依赖报错，但**彻底破坏了 Spring Bean 的生命周期设计原则**！Spring 要求 AOP 代理作为 Bean 初始化完成后的最后一步增强（`postProcessAfterInitialization`）；绝大部分 Bean 根本没有循环依赖，为了极少数循环依赖场景强行把整个容器的代理创建全部提前到属性填充之前，既违背扩展点契约，也可能让某些依赖完整属性或初始化态的自定义后置处理器出错。
   - **三级缓存的真正价值**：用 `ObjectFactory` 实现**“AOP 代理创建的延迟触发”**——**没有循环依赖时，L3 里的 Lambda 永远不被调用，代理照常在初始化之后创建；只有真正撞上循环依赖时，才迫不得已通过 `getEarlyBeanReference()` 提前把代理造出来！**

2. **反证二：如果砍掉二级缓存，只保留 L1 + L3，会发生什么？**
   假设出现**多角循环依赖**：A 依赖 B 和 C，同时 B 依赖 A、C 也依赖 A，且 A 需要 AOP 代理。
   - B 创建时触发 `getBean("a")`，调用 L3 的 `ObjectFactory.getObject()` 生成了代理对象 `proxyA_1`；
   - 紧接着 C 创建时也触发 `getBean("a")`，因为没有 L2 缓存刚才造好的 `proxyA_1`，只能**再执行一次 L3 的 `ObjectFactory.getObject()`**，又动态生成了一个全新的代理对象 **`proxyA_2`**！
   - 结果 B 和 C 持有的不是同一个实例，**直接打破了 Singleton 单例契约**！二级缓存的核心作用就是：**缓存同一个半成品（尤其是提前造出来的早期代理对象），确保在一次循环依赖期间无论多少个 Bean 来找 A，拿到的都是同一个引用。**

> 🔎 **追问：哪些循环依赖是三级缓存死活解决不了的？怎么破局？**

必须一口气答出 **4 种无解场景**（答到第 4 种基本直接拿满分）：

1. **构造器注入形成的循环依赖**：因为构造器参数在 `createBeanInstance()` 实例化阶段就需要拿到完整依赖，此时当前 Bean 连对象都没 `new` 出来，根本还没走到 `addSingletonFactory()` 放三级缓存那一步！
   - **解法**：在任意一方的构造器参数上加 **`@Lazy`**（原理：Spring 会通过 `ContextAnnotationAutowireCandidateResolver` 立刻塞进去一个轻量懒加载代理占位符，让构造器先顺利走完，等真正第一次调用方法时才去容器拉取真实 Bean）；或者从架构上提取公共底层 Service 彻底拆环。
2. **`prototype` 原型作用域的循环依赖**：原型 Bean 每次请求都新建实例，压根不进单例三级缓存池，互相依赖必死循环，Spring 直接抛出 `BeanCurrentlyInCreationException`。
3. **单方为 `singleton`、另一方为 `prototype` 且由 `prototype` 先触发**：同样可能因原型无法缓存而报错。
4. **字段注入配合 `@Async` 导致的循环依赖报错**：即便你用的是 `@Autowired` 字段注入，如果 A 方法上加了 `@Async`，依然可能启动报错！因为 `@Async` 的代理处理器 `AsyncAnnotationBeanPostProcessor` 并**没有实现 `SmartInstantiationAwareBeanPostProcessor.getEarlyBeanReference()`**——B 通过三级缓存拿到的是原始 `rawA`，而 A 走到最后被包装成了 `asyncProxyA`，Spring 校验发现暴露出去的对象不是最终代理，立刻抛出 `BeanCurrentlyInCreationException`！解法同样是在注入点加 `@Lazy` 或拆解循环依赖。

> **工程补充**：从 **Spring Boot 2.6** 开始，官方已经将 `spring.main.allow-circular-references` 默认改为 **`false`**，默认禁止循环依赖启动！面试时顺带提一句：“虽然 Spring 三级缓存能兜底单例 Setter/字段循环依赖，但循环依赖本质是模块职责划分不清的坏味道，现代项目更推荐默认禁止、用分层抽离或事件解耦（`ApplicationEvent`）根治。”

### 依赖注入的方式

> 💡 **面试官：Spring 支持哪几种依赖注入方式？为什么 Spring 官方明确推荐构造器注入，反而不推荐字段 `@Autowired` 注入？**

Spring 主要有三种依赖注入方式：

| 注入方式 | 核心优点 | 核心缺点 | 推荐程度 |
| - | - | - | - |
| **构造器注入** | 支持 `final` 不可变字段（天然安全发布）；**强制显式暴露必需依赖**，依赖过多时构造参数拉长会立刻发出“类职责过重”的坏味道警告；**脱离 Spring 容器可直接 `new` 传 Mock 做纯单元测试**；无 NPE 风险 | 无法靠三级缓存自动解循环依赖（反而倒逼写出无环好架构） | **官方首推**（搭配 Lombok `@RequiredArgsConstructor` 写法极简洁） |
| **Setter 注入** | 适合**可选依赖**或需要运行期动态重新赋值的场景；支持三级缓存解循环依赖 | 无法用 `final` 修饰，依赖可能为 `null` | 仅用于可选依赖 |
| **字段注入（`@Autowired` 直接标字段）** | 代码最少、写法顺手 | 违背单一职责却不易察觉（类里偷偷塞十几个 `@Autowired` 毫无阻力）；强耦合 Spring 反射容器，单元测试不能直接 `new`；无法声明 `final`；容易掩盖循环依赖 | **官方不推荐** |

> 🔎 **追问：只有一个构造器的时候，还需要显式写 `@Autowired` 吗？**

从 **Spring 4.3** 起，如果一个 Bean **只有一个有参构造方法**，Spring 会自动隐式使用这个构造器进行依赖注入，不需要额外写 `@Autowired`。但如果类里存在**多个重载构造器**，必须明确在其中一个上标 `@Autowired`（或提供无参构造器），否则 Spring 无法推断该调用哪一个，启动时会直接报错。

### Bean的作用域

> 💡 **面试官：Spring Bean 有哪些作用域？默认的 `singleton` 是线程安全的吗？如果一个 `singleton` Bean 里需要注入一个 `prototype` Bean 会踩什么坑？**

Spring 定义了 5 种核心作用域（WebSocket 场景下还有 `websocket`）：
- **`singleton`（默认）**：每个 Spring IoC 容器中仅存在一个共享实例（注意：范围是单个 `ApplicationContext`，不是整个 JVM）。
- **`prototype`（原型）**：每次通过容器请求（`getBean` 或注入点解析）都创建一个全新实例，容器创建交付后不再负责其销毁。
- **`request`**（Web 专属）：每个 HTTP 请求创建一个新实例，请求结束即销毁。
- **`session`**（Web 专属）：每个 HTTP Session 共享一个实例。
- **`application`**（Web 专属）：整个 `ServletContext` 生命周期共享一个实例。

**`singleton` 的线程安全边界**：
Spring 容器**不会**为单例 Bean 提供任何额外的线程安全锁保护！
- **无状态 Bean（Stateless）**：如绝大多数 Controller、Service、DAO，只有只读依赖引用、没有可变的成员变量，所有业务数据都落在方法局部栈变量里——天生线程安全。
- **有状态 Bean（Stateful）**：一旦在单例 Service 里定义了可变成员变量（比如 `private int count;`、`private SimpleDateFormat sdf;`、共享 `HashMap`），高并发下多个请求线程同时读写必然出现脏数据甚至异常！解决阶梯：**优先把变量下沉为方法局部变量 → 改用不可变或线程安全类（`DateTimeFormatter`、`ConcurrentHashMap`） → 按线程隔离的上下文用 `ThreadLocal`（`try-finally` 必 `remove()`） → 确需独立实例再改为 `prototype` 或 `request` 作用域**。

> 🔎 **追问：把一个 `prototype`（或 `request`）作用域的 Bean 直接 `@Autowired` 进一个 `singleton` Service 里，每次调用都会拿到新实例吗？**

**不会！这是极经典的面试坑！**
因为 `singleton` Service 在容器启动时**只注入一次依赖**，那个 `prototype` Bean 在注入那一瞬间就被“焊死”在单例字段里了，之后无论调多少次方法，用的始终是最初那同一个对象，原型作用域彻底形同虚设！

**三种标准解法**：
1. **注入 `ObjectProvider<MyPrototypeBean>`（最推荐、无侵入）**：每次在方法内部调 `provider.getObject()`，动态向容器要一个新实例。
2. **在原型 Bean 上加 `@Scope(value = "prototype", proxyMode = ScopedProxyMode.TARGET_CLASS)`**：给单例注入一个 CGLIB 动态代理壳，每次调用方法时由代理动态去容器获取新实例（`request` 作用域 Bean 默认就需要这种方式注入到单例 Controller/Service 中）。
3. **使用 `@Lookup` 方法注入**：声明一个抽象或空方法标上 `@Lookup`，Spring 通过 CGLIB 重写该方法每次返回容器新实例。

## 03 SpringAOP

Spring AOP 是把事务、日志、鉴权、限流从业务代码里抽离出来的核心武器。高频榜通常会问“JDK 和 CGLIB 区别”，而深度面试一定追问到底：**代理对象到底在什么时候织入、为什么 Spring Boot 2.x 默认全切 CGLIB、为什么 `final`/`private` 无法增强、多切面按 `@Order` 怎么组成拦截器责任链、以及 AOP 失效的所有隐蔽坑。**

### 什么是AOP

> 💡 **面试官：什么是 AOP？Spring AOP 和 AspectJ 是什么关系？它们的织入时机一样吗？**

**AOP（Aspect-Oriented Programming，面向切面编程）**是对 OOP 的横向补充。OOP 按业务领域纵向封装类与对象，而像**声明式事务、审计日志、接口耗时监控、权限校验、分布式锁、幂等防重**这类与核心业务正交、却散落在几十个类里的**横切关注点（Cross-cutting Concerns）**，强行写进业务方法会造成代码极度污染和重复。AOP 的做法就是把这些横切逻辑抽成独立的**切面（Aspect）**，在不修改目标源码的前提下动态织入目标方法前后。

**面试高分区分：Spring AOP vs 完整 AspectJ**

| 对比维度 | Spring AOP | 完整 AspectJ |
| - | - | - |
| 织入时机 | **运行期织入（Runtime Weaving）**：Bean 初始化后通过动态代理生成代理对象 | **编译期织入（CTW）**、**编译后织入（PCW）** 或 **类加载期织入（LTW）**，直接修改 `.class` 字节码 |
| 拦截粒度 | **仅支持 Spring Bean 的方法级执行**（`method execution`） | 支持构造器、字段读写、静态方法、普通 `new` 出的非 Spring 对象等任意连接点 |
| 注解借用关系 | Spring AOP 只是**借用了 AspectJ 的注解风格**（`@Aspect`、`@Pointcut`、`@Around`）和切点解析器，底层执行引擎完全是 Spring 自己的动态代理 | 独立的完整 AOP 编译器与运行时框架 |
| 性能与复杂度 | 无需特殊编译器，无缝集成 Spring IoC，能覆盖 95% 业务场景 | 零代理层开销、无 `this` 自调用失效问题，但构建和调试链路重 |

### AOP的核心概念

> 💡 **面试官：AOP 的切面、连接点、切点、通知、Advisor 怎么用一句话分清？**

| 概念 | 英文 | 精确含义（以 Spring AOP 视角） |
| - | - | - |
| 连接点 | `JoinPoint` | 程序执行中可以被拦截的候选点；在 Spring AOP 中**永远指某个 Bean 方法的执行** |
| 切点 | `Pointcut` | 一组过滤规则（表达式或注解），定义“到底要拦截哪些连接点” |
| 通知 | `Advice` | 拦截命中后具体要执行的增强逻辑及执行时机（`@Before` / `@After` / `@AfterReturning` / `@AfterThrowing` / `@Around`） |
| 切面 | `Aspect` | 切点 + 通知的模块化封装（`@Aspect` 类），对应面向业务开发者的高层抽象 |
| 通知器 | `Advisor` | **Spring AOP 源码内部真正的底层抽象**，把一个 `Pointcut` 和一个 `Advice` 绑在一起；Spring 会把 `@Aspect` 类里的通知方法全部解析拆解成一个个 `InstantiationModelAwarePointcutAdvisor` |
| 目标对象 / 代理对象 | `Target` / `Proxy` | 被增强的原始业务对象，以及包裹了拦截器链、最终暴露进 IoC 容器的代理外壳 |

### 动态代理的实现

> 💡 **面试官：Spring AOP 底层 JDK 动态代理和 CGLIB 有什么区别？代理对象是在 Bean 生命周期的哪个精确节点生成的？为什么 Spring Boot 2.x 起默认改成了优先 CGLIB？**

先定准**织入时机**：Spring AOP 依靠后置处理器 **`AnnotationAwareAspectJAutoProxyCreator`**（父类是 `AbstractAutoProxyCreator`）完成代理生成：
- **常规路径**：在 Bean 的 **`postProcessAfterInitialization()`**（属性填充与初始化全部完成后）调用 `wrapIfNecessary()`，扫描所有匹配当前 Bean 方法的 `Advisor`；如果匹配列表非空，就通过 `ProxyFactory` 创建代理对象替换原始 Bean 返回。
- **循环依赖路径**：如果该 Bean 在未初始化前就被别的 Bean 提前请求，三级缓存会回调 `AbstractAutoProxyCreator.getEarlyBeanReference()` 提前触发 `wrapIfNecessary()` 生成代理。

再看两种底层动态代理的核心对决：

| 对比维度 | JDK 动态代理（`JdkDynamicAopProxy`） | CGLIB 字节码代理（`CglibAopProxy`） |
| - | - | - |
| 底层机制 | 基于**接口**：`Proxy.newProxyInstance()` 运行期生成实现目标接口的代理类（如 `Proxy` 动态类），方法调用转发给 `InvocationHandler.invoke()` | 基于**继承**：底层用 ASM 字节码框架生成目标类的 CGLIB 动态子类（`SpringCGLIB` 代理子类），重写父类方法转发给 `MethodInterceptor.intercept()` |
| 目标类要求 | 目标类**必须至少实现一个接口** | 目标类无需实现接口，但**不能是 `final` 类** |
| 无法增强的方法 | 非接口定义的公开方法、`static` 方法 | **`final`、`private`、`static` 方法**（Java 语法禁止子类重写） |
| 方法调用开销 | 通过 JDK 反射 `Method.invoke()` 调用目标方法（JDK 8+ 经过内联优化后开销已极小） | 借助 **`FastClass` 索引机制**为每个方法生成整型索引，用 `switch` 直接调用方法避免反射（但首次生成两个字节码类，创建开销略高于 JDK 代理） |
| Spring Framework 默认策略 | 目标有接口默认 JDK，无接口自动回退 CGLIB（`proxyTargetClass = false`） | 需手动设 `@EnableAspectJAutoProxy(proxyTargetClass = true)` 开启 |
| **Spring Boot 2.x / 3.x 默认策略** | 需显式配 `spring.aop.proxy-target-class=false` | **默认全局优先 CGLIB（`proxy-target-class=true`）** |

> 🔎 **追问：为什么 Spring Boot 2.x 以后要违背 Spring Framework 老习惯，默认优先用 CGLIB？**

答案非常工程化——**为了避免让人防不胜防的 `BeanNotOfRequiredTypeException` 启动崩溃！**
假设业务代码里 `UserServiceImpl implements UserService`，同时上面加了 `@Transactional`。在老式 JDK 动态代理下，放进 Spring 容器的代理对象 `$Proxy12` **只实现了 `UserService` 接口，它和 `UserServiceImpl` 没有任何继承关系**！只要团队里有任何一个人在 Controller 或测试类里顺手写了：
```java
@Autowired
private UserServiceImpl userService; // 按实现类注入，而不是按接口注入
```
容器启动立刻直接抛 `BeanNotOfRequiredTypeException` 炸掉！而切换成 CGLIB 后，生成的代理类是 `UserServiceImpl` 的**子类**，它既 `instanceof UserService` 又 `instanceof UserServiceImpl`，不管开发者按接口注入还是按实现类注入都能丝滑跑通，大大降低了踩坑率。

> 🔎 **追问：如果给 Spring Bean 的某个方法加了 `final` 关键字，在 CGLIB 代理下不仅 AOP 失效，还可能莫名其妙报 `NullPointerException`，你知道为什么吗？**

这是非常硬核的底层细节！
CGLIB 生成代理对象实例时（借助 **Objenesis** 绕过构造器直接分配内存），**代理子类对象自身的成员字段全部是 `null`**——所有 `@Autowired` 注入的依赖都在它内部持有的 `target`（原始目标对象）里！
- 调普通 `public` 方法时，CGLIB 重写了该方法，拦截器会把调用转发给真正的 `target.method()`，所以字段全是有值的；
- 但如果你把方法声明成了 **`final`**，CGLIB 子类**无法重写它**！当外部调用 `proxy.finalMethod()` 时，JVM 直接在**代理子类对象本身**上执行了父类字节码——一旦方法体里访问了 `this.orderMapper.select(...)`，因为代理对象自己的 `orderMapper` 字段是 **`null`**，瞬间就会爆出莫名其妙的 **`NullPointerException`**！

### 切点表达式

> 💡 **面试官：Spring AOP 的切点表达式怎么写？日常开发里 `execution` 和 `@annotation` 各自适合什么场景？**

Spring AOP 切点最核心的语法是 **`execution`** 和 **`@annotation`**：

**第一种：`execution` 方法签名表达式**（按包/类/方法结构批量拦截）：

```text
execution(修饰符? 返回类型 包名.类名.方法名(参数列表) 异常?)
```

常用通配符：
- `*`：匹配任意单个元素（任意返回类型、单层包名、任意类名或方法名、任意单个参数）。
- `..`：在包路径中表示当前包及其任意深度的子包；在参数列表中表示 0 个或多个任意类型参数。
- `+`：放在类名后，表示该类及其所有子类/实现类。

常用实战示例：

```java
// 匹配 com.example.service 包及子包下所有类的所有 public 方法
@Pointcut("execution(public * com.example.service..*.*(..))")
public void serviceLayer() {}

// 匹配所有以 create 开头、且第一个参数为 Long 的方法
@Pointcut("execution(* com.example.order..*.create*(Long, ..))")
public void createMethods() {}
```

**第二种：`@annotation` 自定义注解表达式**（业务项目最推荐，精准可控、不怕包重构）：

```java
// 只拦截显式标了 @AuditLog 注解的方法，且直接把注解对象绑定进通知参数
@Around("@annotation(auditLog)")
public Object around(ProceedingJoinPoint pjp, AuditLog auditLog) throws Throwable {
    // 读取 auditLog.action()，执行前/后记录操作日志
    return pjp.proceed();
}
```

**第三种：其他常用指示符**：
- `@within(com.example.MyAnno)`：匹配类上标注了指定注解的所有方法。
- `within(com.example.service..*)`：按类型匹配整个包或类下的所有方法（粒度只到类级）。
- `bean(*Service)`：按 Spring 容器里的 Bean 名称通配匹配。
- 支持 `&&`、`||`、`!` 组合表达式精确圈定范围。

### 多切面与通知的执行顺序

> 💡 **面试官：一个方法同时命中了多种通知，甚至同时被多个 `@Aspect` 切面拦截（比如既有日志切面、又有分布式锁切面、还有 `@Transactional`），它们的执行顺序底层是怎么控制的？**

这里要拆成**同切面内**和**多切面间**两层来讲，而且有一个版本演进细节非常加分：

#### 1. 单个切面内 5 种通知的执行顺序
从 **Spring 5.2.7** 起（包括所有 Spring Boot 2.3+ / 3.x），Spring 修正了早期通知时序不直觉的问题，把 `@After` 放到了真正类似 `finally` 的外层位置：
- **正常返回**：`@Around 前半段` → `@Before` → **目标方法执行** → `@AfterReturning` → `@After` → `@Around 后半段`
- **抛出异常**：`@Around 前半段` → `@Before` → **目标方法抛异常** → `@AfterThrowing` → `@After` → `@Around 后半段（除非 try-catch 住，否则跳过）`

（注：早期 Spring 4.x ～ 5.2.6 中，`@After` 反而在 `@AfterReturning` / `@AfterThrowing` 之前执行；面试提一句版本差异，立刻体现你真踩过坑。）

#### 2. 多个切面的执行顺序：责任链 + 同心圆（洋葱模型）
底层在代理拦截时，Spring 会把命中的所有 `Advisor` 转成按优先级排好序的 **`MethodInterceptor` 拦截器列表**，交给 **`ReflectiveMethodInvocation.proceed()`** 递归推进——本质就是经典的**责任链模式**！

优先级由 **`@Order(value)`** 或实现 `Ordered` 接口控制：**数值越小，优先级越高，排在拦截器链越外层（越先进去、越晚出来）**。未指定 `@Order` 时默认为 `Ordered.LOWEST_PRECEDENCE`（`Integer.MAX_VALUE`），处于最内层。

```mermaid
flowchart LR
    A["@Order(1) 分布式锁前: 尝试加锁"] --> B["@Order(2) 事务切面前: 开启 DB 事务"]
    B --> C["目标 Service 方法"]
    C --> D["@Order(2) 事务切面后: 提交 / 回滚 DB 事务"]
    D --> E["@Order(1) 分布式锁后: 释放锁"]
```

继续上面这个经典生产案例——**分布式锁切面 + `@Transactional` 事务切面的顺序绝对不能写反！**
- **正确顺序**：**锁在事务外层**（分布式锁 `@Order(1)`，事务切面默认最低优先级在里层）。先拿到锁 → 再开事务读库修改 → **先提交事务让改动对其他线程可见** → 最后释放锁！
- **反例灾难**：如果把事务放在锁外层（锁先释放、事务还没提交），线程 A 刚释放分布式锁，线程 B 立马抢到锁进来读数据库，因为线程 A 的事务还没 `commit`，B 读到的还是旧库存/旧余额，分布式锁直接形同虚设导致超卖！

### AOP的局限性与失效场景全清单

> 💡 **面试官：为什么有时候写了切面或 `@Transactional` 完全没触发？能系统梳理一下 Spring AOP 失效的全部场景和实战解法吗？**

把 AOP 失效按根因归成 **5 大类清单**，面试里一气呵成说出来极有条理：

| 序号 | AOP 失效场景 | 底层根因 | 修复方式 |
| - | - | - | - |
| 1 | **同类内部 `this` 自调用**（`methodA()` 调 `this.methodB()`） | `this` 指向的是原始目标对象而非代理外壳，调用完全绕开了 `MethodInterceptor` 链 | 拆类 / `@Lazy` 自注入 / `ObjectProvider` / `AopContext` |
| 2 | **方法修饰符为 `private`、`protected`、`default` 或 `final` / `static`** | Spring 事务/AOP 默认策略过滤非 `public`；CGLIB 子类语法上无法重写 `final`、`private`、`static` | 改为普通 `public` 实例方法 |
| 3 | **目标对象是手动 `new` 出来的（未被 Spring 托管）** | 没经过 IoC 容器和 `BeanPostProcessor`，根本没生成代理对象 | 交给容器管理并通过依赖注入获取 |
| 4 | **在构造器或 `@PostConstruct` 中调用增强方法** | 此时还未走到 `postProcessAfterInitialization()`，代理尚未诞生 | 移至 `ApplicationRunner` 或 `ContextRefreshedEvent` 阶段触发 |
| 5 | **切点表达式写错，或切面类漏加 `@Component`** | 切面未注册进容器成为 `Advisor`，或签名未匹配上目标方法 | 检查切面 Bean 注册及切点通配符（尤其是 `..` 与 `*`） |

> 🔎 **追问：面对同类内部 `this` 自调用导致 AOP 失效，实战里你最推荐哪种解法？各种解法有什么利弊？**

按**工程推荐优先级**排序有四种解法：

**方案一（最优解）：把被增强的方法拆到独立的 Service / Helper Bean 中**。符合单一职责原则，天然走容器代理调用，无任何隐晦技巧或循环依赖风险：

```java
@Service
@RequiredArgsConstructor
public class OrderService {
    private final OrderTxHelper orderTxHelper;

    public void createOrder() {
        // 外部 Bean 调用，必然经过代理对象
        orderTxHelper.saveOrderInTx();
    }
}
```

**方案二（次优解）：注入 `ObjectProvider<OrderService>` 或 `@Lazy` 自注入**。不想为了一个小方法拆新类时非常实用，而且完美兼容 Spring Boot 2.6+ 默认关闭循环依赖的配置：

```java
@Service
public class OrderService {
    @Autowired
    @Lazy
    private OrderService selfProxy; // 注入的是懒加载代理，不会触发循环依赖报错

    public void createOrder() {
        selfProxy.saveOrderInTx();
    }

    @Transactional(rollbackFor = Exception.class)
    public void saveOrderInTx() { /* DB 操作 */ }
}
```

**方案三（备选解）：`AopContext.currentProxy()`**。需要在启动类开启 `@EnableAspectJAutoProxy(exposeProxy = true)`，底层会把当前代理塞进 `ThreadLocal` 中。缺点是对代码侵入强、容易忘开配置导致运行时抛 `IllegalStateException`，且每次代理调用都要多一次 `ThreadLocal` 读写。

**方案四（底层重型解）：切换 AspectJ 编译期/加载期织入**。彻底摆脱动态代理限制，连 `this` 和 `private` 方法都能增强，但会增加构建插件或 Java Agent 运维复杂度，常规业务系统极少为此引入。

## 04 Spring常见注解

Spring 注解题在深度面试里绝不是让你报菜名，而是借注解考**容器行为差异**：比如 `@Repository` 比 `@Component` 多做了什么、`@Autowired` 和 `@Resource` 谁先按名谁先按类型、`@Configuration` 的 Full 模式和 Lite 模式底层差了一层什么黑科技。

### 组件注册类注解

> 💡 **面试官：`@Component`、`@Service`、`@Repository`、`@Controller` 只是语义分层不同吗？它们在 Spring 容器底层有没有真正的功能差异？**

表面上看，后三者都以 `@Component` 为元注解，都能被 `@ComponentScan` 扫进容器，分别对应业务层、持久层、控制层。但面试官问这句，就是在等你答出**两个真正的功能差异**（答出来直接加分）：

1. **`@Controller` 具有 Web 路由识别能力**：`RequestMappingHandlerMapping` 在初始化路由映射表时，源码 `isHandler(Class<?> beanType)` 会明确判断类上是否存在 **`@Controller`** 或 `@RequestMapping` 注解！如果把一个接口类只标 `@Component` 或 `@Service`（类上没标 `@RequestMapping`），哪怕方法上写了 `@GetMapping`，Spring MVC 也根本不会把它注册为 HTTP 接口。
2. **`@Repository` 具备持久层异常自动转译能力**：Spring 的 `PersistenceExceptionTranslationPostProcessor` 会自动为标了 `@Repository` 的 Bean 生成代理，将底层各家 ORM/JDBC 厂商抛出的原生持久化异常（如 Hibernate、JPA 的原生异常）统一转译成 Spring 体系无关的 **`DataAccessException`** 非受检异常家族，让上层业务代码不与特定数据库驱动耦合。
3. **`@Service` 目前没有额外行为差异**，主要用于清晰表达业务逻辑层语义，并方便 AOP 切点按 `@within(org.springframework.stereotype.Service)` 精准批量拦截。

### `@Autowired` 和 `@Resource`

> 💡 **面试官：`@Autowired` 和 `@Resource` 底层解析逻辑到底差在哪？如果容器里有两个同类型 Bean，它们分别怎么处理？**

这是极高频的源码对比题，关键在于把**所属规范、处理器、解析顺序、支持位置**四个维度答得丝毫不差：

| 对比维度 | `@Autowired` | `@Resource` |
| - | - | - |
| 所属标准 | Spring 框架原生注解（`org.springframework.beans.factory.annotation`） | JDK 标准注解（JSR-250，`javax.annotation` / Spring 6 为 `jakarta.annotation`） |
| 底层处理器 | `AutowiredAnnotationBeanPostProcessor` | `CommonAnnotationBeanPostProcessor` |
| 默认装配策略 | **严格先按类型（`byType`）** | **默认先按名称（`byName`），找不到再回退按类型（`byType`）** |
| 支持标注位置 | 构造器、方法（Setter/普通方法）、字段、方法参数 | **仅支持字段和单参数 Setter 方法，不能标在构造器上** |
| 冲突消歧手段 | `@Qualifier("beanName")` / `@Primary` / 字段名兜底匹配 | 直接用 `@Resource(name = "beanName")` 或 `type = Xxx.class` |
| 允许为空 | `@Autowired(required = false)` | 不原生支持 `required = false` |

**把两者遇到多个同类型 Bean 时的精确匹配顺序讲清楚**（最能体现读过源码）：
- **`@Autowired` 的查找流程**：
  1. 先按字段/参数声明的**类型**去容器捞所有候选 Bean；
  2. 如果只找到 1 个，直接注入；
  3. 如果找到多个，先看有没有指定 **`@Qualifier`**（按限定符过滤）；没有的话看候选里有没有唯一一个标了 **`@Primary`** 的；再没有看 `@Priority`；最后还会尝试把**字段名 / 参数名**和候选 Bean 名称做一次精确匹配！全都没法唯一确定才抛 `NoUniqueBeanDefinitionException`。
- **`@Resource` 的查找流程**（分 4 种写法）：
  1. 同时指定 `name` 和 `type`：必须在容器里找到名称和类型**完全匹配**的唯一 Bean，否则报错；
  2. 只指定 `name`：严格按 `byName` 查找，找不到直接报错（**不会回退按类型**）；
  3. 只指定 `type`：严格按 `byType` 查找，找不到或找到多个直接报错；
  4. **都不指定（最常用）**：默认拿**字段名（或 Setter 属性名）**先去容器查 `byName`；如果按名字没找到，再自动回退按字段类型 `byType` 查找！

**工程实践建议**：用构造器注入时统一用 `@Autowired`（单构造器可省略）配合 `@Qualifier`；仅字段注入且想避免强绑定 Spring API、或习惯直接按 Bean 名精确绑定时可用 `@Resource`。

### `@Configuration` 和 `@Bean`

> 💡 **面试官：`@Configuration` 里的 `proxyBeanMethods = true` 和 `false` 到底有什么区别？在 `@Component` 里写 `@Bean` 会发生什么？**

这道题直接区分普通使用者和读过 Spring 源码的工程师，核心就是 **`Full`（完整模式）vs `Lite`（轻量模式）** 的底层代理机制！

看下面一段非常经典的代码——在配置类里，方法 `serviceB()` 直接调用了同类的另一个 `@Bean` 方法 `serviceA()`：

```java
@Configuration(proxyBeanMethods = true) // 默认就是 true（Full 模式）
public class AppConfig {

    @Bean
    public ServiceA serviceA() {
        return new ServiceA();
    }

    @Bean
    public ServiceB serviceB() {
        // 关键：直接调同类方法 serviceA()！
        return new ServiceB(serviceA());
    }
}
```

- **Full 模式（`@Configuration` 且 `proxyBeanMethods = true`，默认）**：
  容器启动时，`ConfigurationClassPostProcessor` 会通过 **`ConfigurationClassEnhancer`** 用 CGLIB 给 `AppConfig` 动态生成一个代理子类！当 `serviceB()` 内部执行 `this.serviceA()` 时，会被代理子类的 `BeanMethodInterceptor` 拦截：**它不会傻傻地再 `new ServiceA()`，而是转头去 `beanFactory.getBean("serviceA")` 把容器里已经注册好的那个单例拿出来返回！** 这样保证了全局唯一单例。
- **Lite 模式（`@Configuration(proxyBeanMethods = false)`，或者把 `@Bean` 写在普通 `@Component` / `@Service` 类里）**：
  Spring **不会**为这个配置类生成 CGLIB 代理子类！
  - **代价**：如果你还在 `serviceB()` 里直接写 `this.serviceA()`，它就是一次普通 Java 方法调用，会硬生生 **`new` 出第二个脱离 Spring 容器管理的 `ServiceA` 野生对象**（不仅破坏单例，这个新对象也不会享受 AOP/事务增强）！
  - **收益**：省掉了大量 CGLIB 字节码生成、类加载和 Metaspace 内存开销，**显著加快应用启动速度**！这也是为什么从 Spring Boot 2.2 起，官方源码里绝大多数自动配置类都显式加上了 `proxyBeanMethods = false`。

> 🔎 **追问：那在 `proxyBeanMethods = false`（Lite 模式）下，一个 `@Bean` 需要依赖另一个 `@Bean` 怎么办？**

**不要直接调同类方法，改用 `@Bean` 方法参数注入！**
```java
@Configuration(proxyBeanMethods = false) // Lite 模式，零 CGLIB 代理开销
public class AppConfig {

    @Bean
    public ServiceA serviceA() {
        return new ServiceA();
    }

    @Bean
    public ServiceB serviceB(ServiceA serviceA) { // Spring 自动从容器按类型注入单例！
        return new ServiceB(serviceA);
    }
}
```
只要写在 `@Bean` 方法的参数列表里，Spring 在调用工厂方法实例化 `ServiceB` 时会自动走容器的依赖解析流程（规则等同 `@Autowired`），既拿到了真正的容器单例（含 AOP 代理），又省去了配置类的 CGLIB 代理开销，属于一举两得的最佳实践。

### Web 层常见注解

> 💡 **面试官：Web 层几个取参注解（`@RequestParam`、`@PathVariable`、`@RequestBody`、`@RequestHeader`）怎么区分？顺便说下 `@Validated` 和 `@Valid` 校验注解有什么区别？**

先用一张表把 Web 层取参边界划清：

| 注解 | 数据来源位置 | 典型用途与注意细节 |
| - | - | - |
| `@RestController` | 类级别 | 组合 `@Controller` + `@ResponseBody`，所有方法默认走 `HttpMessageConverter` 写出响应体 |
| `@PathVariable` | URL 路径模板变量（`/orders/{id}`） | RESTful 资源定位，注意路径参数默认必填 |
| `@RequestParam` | URL QueryString（`?page=1`）或表单 `x-www-form-urlencoded` | 分页筛选、简单参数；非必填务必设 `required = false` 或 `defaultValue` |
| `@RequestBody` | HTTP 请求体（JSON/XML 字节流） | 复杂 DTO 创建/更新请求，一个方法最多只能有一个 |
| `@RequestHeader` / `@CookieValue` | HTTP 请求头 / Cookie | 提取租户 ID、TraceId、Token、设备型号等元信息 |

**高频附带追问：`@Validated`（Spring）vs `@Valid`（JSR-303 / Jakarta Validation）**
- **分组校验**：只有 Spring 的 **`@Validated(CreateGroup.class)`** 支持按场景分组（比如新增时 `id` 必须为空、修改时 `id` 必须非空）；`@Valid` 不支持分组。
- **嵌套对象级联校验**：如果 DTO 里嵌套了一个子对象字段 `private Address address;`，想让 `Address` 内部规则也生效，**必须在嵌套字段上标 `@Valid`**（`@Validated` 不能标在成员变量字段上）。
- **方法级别直接校验**：在 Service/Controller 类上标 `@Validated`，可以借助 Spring AOP 直接对普通方法参数（如 `@NotNull Long userId`）做校验，失败抛出 `ConstraintViolationException`。

## 05 Spring事务

Spring 事务是后端面试里**故障导向最强、追问最密集**的一章。单背“7 种传播行为、5 种隔离级别”只能拿及格分；真正拉开差距的，是**底层 `ThreadLocal` 连接绑定机制、`REQUIRES_NEW` 挂起外层却不放连接导致的连接池死锁、8 大失效场景全覆盖，以及用 `TransactionTemplate` 拆长事务和防事务未提交就发 MQ 的实战设计。**

### Spring事务的基本概念

> 💡 **面试官：Spring 声明式事务 `@Transactional` 底层是怎么跑起来的？它是怎么保证同一个事务里连续调三个 DAO 方法用的是同一条数据库连接的？**

Spring 事务抽象了顶层接口 **`PlatformTransactionManager`**（JDBC/MyBatis 下最常用 `DataSourceTransactionManager`，JPA 下用 `JpaTransactionManager`），并提供编程式（`TransactionTemplate`）与声明式（`@Transactional`）两种用法。

**声明式事务底层完整拦截链路**（核心类：`TransactionInterceptor` + `TransactionAspectSupport` + `TransactionSynchronizationManager`）：

```mermaid
flowchart TD
    A["调用方调用代理对象 proxy.createOrder()"] --> B["TransactionInterceptor.invoke() 拦截"]
    B --> C["读取 @Transactional 属性: 传播行为/隔离级别/超时/只读/回滚规则"]
    C --> D["DataSourceTransactionManager.doBegin(): 从连接池取 Connection，设 autoCommit=false"]
    D --> E["TransactionSynchronizationManager 将 ConnectionHolder 绑定到当前线程 ThreadLocal"]
    E --> F["执行目标方法 (所有 DAO 从同一 ThreadLocal 取出同一条 Connection)"]
    F --> G{"目标方法是否抛出异常?"}
    G -->|正常返回| H["doCommit() 提交事务"]
    G -->|抛出异常| I{"异常是否命中 rollbackOn 回滚规则?"}
    I -->|命中| J["doRollback() 回滚事务"]
    I -->|未命中| H
    H --> K["清理 ThreadLocal、恢复 autoCommit=true 并归还连接到连接池"]
    J --> K
```

**面试官最爱问的核心机制：“同一事务里三个 Mapper/DAO 怎么拿到同一条连接？”**
全靠 **`TransactionSynchronizationManager`** 内部维护的一个 `ThreadLocal<Map<Object, Object>> resources`！
- 事务开启时，`DataSourceTransactionManager.doBegin()` 从连接池（如 HikariCP）借出一条物理 JDBC `Connection`，关闭自动提交（`con.setAutoCommit(false)`），再以 **`DataSource` 为 key、`ConnectionHolder` 为 value** 绑进当前线程的 `ThreadLocal` 里；
- 之后在当前事务方法内，无论调用多少个 Mapper / `JdbcTemplate`，它们获取连接时走 `DataSourceUtils.getConnection(dataSource)`，都会**优先从当前线程的 `ThreadLocal` 里取出这条已经绑定好的 `Connection`**，而不是重新找连接池借新连接！
- 事务提交或回滚结束后，在 `doCleanupAfterCompletion()` 中解绑 `ThreadLocal`，恢复连接的 `autoCommit` 与隔离级别，再把连接归还连接池。

### 事务的传播机制

> 💡 **面试官：Spring 定义的 7 种事务传播行为分别是什么？重点讲透 `REQUIRED`、`REQUIRES_NEW` 和 `NESTED` 的底层区别——特别是 `REQUIRES_NEW` 在线上最容易踩什么致命大坑？**

事务传播行为解决的是**“带有事务的方法 A 调用方法 B 时，事务边界如何传递或隔离”**的问题：

| 传播行为 | 外层已有事务 | 外层没有事务 | 底层要点与适用场景 |
| - | - | - | - |
| **`REQUIRED`（默认）** | 加入外层事务（共享同一物理连接与提交点） | 新建一个事务 | 90% 常规主业务默认选项 |
| **`REQUIRES_NEW`** | **挂起外层事务**，另向连接池借一条新连接开启完全独立事务 | 新建一个事务 | 独立审计日志、流水凭证、发券失败记录（需警惕连接池死锁！） |
| **`NESTED`** | 在**同一条物理连接**上通过 JDBC `Savepoint` 建立嵌套保存点 | 新建一个事务 | 批量导入部分失败局部回滚、主单可容忍子步骤失败 |
| `SUPPORTS` | 加入外层事务 | 非事务方式执行 | 可跟外层事务走、单调也可不加事务的查询方法 |
| `MANDATORY` | 加入外层事务 | **直接抛出异常** | 强制要求上游必须已开启事务的底层原子写方法 |
| `NOT_SUPPORTED` | **挂起外层事务**，以非事务方式执行 | 非事务方式执行 | 明确不希望受事务托管的非关键查询/独立操作 |
| `NEVER` | **直接抛出异常** | 非事务方式执行 | 严格禁止在事务上下文中被调用的方法 |

#### 深度踩坑一：`REQUIRES_NEW` 挂起外层事务却“不释放外层连接”引发的连接池死锁！

> 🔎 **追问：既然 `REQUIRES_NEW` 可以挂起外层事务，为什么高并发下很容易直接把数据库连接池打死锁？**

**因为“挂起事务（suspend）”只是把外层事务的 `ConnectionHolder` 从当前线程的 `ThreadLocal` 暂存到 `SuspendedResourcesHolder` 对象里，它绝对不会把这条数据库连接归还给连接池！**（外层事务还没提交或回滚，物理连接上还挂着未提交状态和行锁，根本不可能还给别人用！）

算一笔极其震撼的并发账：
- 假设 HikariCP 连接池最大连接数 `maximumPoolSize = 10`；
- 外层方法 `createOrder()` 是 `REQUIRED`，内部调用 `logService.saveLog()` 是 `REQUIRES_NEW`；
- 瞬间打进来 **10 个并发请求**同时进入 `createOrder()`，这 10 个线程瞬间把连接池里全部 **10 条连接**领光了；
- 接着 10 个线程全部执行到 `logService.saveLog()`，试图以 `REQUIRES_NEW` 再向连接池申请**第 2 条连接**；
- 此时池里可用连接数为 **0**！10 个线程全都拿着第 1 条连接不撒手、同时死等别人释放第 2 条连接——**典型的数据库资源环路死锁**！最终 10 个请求全部卡死直到 `connectionTimeout`（默认 30 秒）集体超时崩溃，直接引发雪崩！

**规避方案**：
1. 尽量避免在同一调用链路内嵌套使用 `REQUIRES_NEW`；
2. 审计日志、埋点等异步副流程优先改为**事务外写、异步线程池写或发 MQ 解耦**；
3. 如果业务确实强依赖 `REQUIRES_NEW`，保证 `连接池最大连接数 > (最大并发工作线程数 × 单请求最大嵌套连接数)`，或者直接将独立日志拆分到独立数据源连接池。

#### 深度踩坑二：`REQUIRED` 下内层抛异常被外层 `catch` 住，为什么提交时依然爆 `UnexpectedRollbackException`？

> 🔎 **追问：方法 A 和方法 B 都是默认 `REQUIRED`，A 调 B 时用 `try-catch` 把 B 抛出的异常吃掉了，A 最终能正常提交吗？**

**不能！A 提交时会直接抛出 `UnexpectedRollbackException: Transaction rolled back because it has been marked as rollback-only`！**
原因在于：A 和 B 共享的是**同一个底层物理事务**。当 B 方法抛出 `RuntimeException` 走出 B 的代理拦截器时，`TransactionInterceptor` 发现当前是参与外层事务而非新建事务，不会立刻回滚数据库，但它会在共享事务状态上打一个红叉标记 **`rollbackOnly = true`**！之后即便 A 把异常 `try-catch` 吞掉并正常走到方法末尾，A 的代理拦截器执行 `commit` 时一检查发现 `globalRollbackOnly == true`，为了维护原子性，强制执行回滚并抛出 `UnexpectedRollbackException`！
如果业务真的想实现“B 失败局部回滚、A 捕获后继续正常提交”，必须把 B 改成 **`NESTED`**（基于数据库 `SAVEPOINT` 回滚到保存点，且不额外占连接）或独立事务 **`REQUIRES_NEW`**。

#### 深度对比：`NESTED` vs `REQUIRES_NEW`
- **连接消耗**：`REQUIRES_NEW` 同一时刻占用 **2 条连接**（易死锁）；`NESTED` 复用**同一条连接**，底层发送 `SAVEPOINT sp_1`、`ROLLBACK TO SAVEPOINT sp_1`。
- **回滚联动**：`REQUIRES_NEW` 里层提交了就彻底落盘，外层后来回滚也撤不回里层；`NESTED` 只是外层事务里的一个保存点，**里层回滚不影响外层（外层 catch 住即可），但一旦外层最终回滚，里层已经执行完的改动也会跟着一起回滚**！
- **框架限制**：`NESTED` 依赖 JDBC `Savepoint`，在 `DataSourceTransactionManager`（MyBatis / JdbcTemplate）下支持良好，但在默认 `JpaTransactionManager`（Hibernate）下通常不被原生支持。

### 事务的隔离级别

> 💡 **面试官：Spring 事务有哪几种隔离级别？Spring 的隔离级别配置是怎么生效到数据库的？`readOnly = true` 真的有用吗？**

Spring 事务枚举 `Isolation` 定义了 **5 种隔离级别**：
1. **`DEFAULT`（默认）**：沿用底层数据库自身的默认隔离级别（MySQL InnoDB 为 `REPEATABLE_READ`，Oracle / PostgreSQL 为 `READ_COMMITTED`）。
2. **`READ_UNCOMMITTED`（读未提交）**：可能发生脏读、不可重复读、幻读，生产禁用。
3. **`READ_COMMITTED`（读已提交）**：消除脏读，允许不可重复读与幻读；在 MySQL InnoDB 下基本不加间隙锁（Next-Key Lock 退化为记录锁），死锁概率明显更低，很多高并发互联网业务会将 MySQL 设为 RC。
4. **`REPEATABLE_READ`（可重复读）**：消除脏读与不可重复读，InnoDB 通过 MVCC（快照读）+ Next-Key Lock（当前读）极大压制幻读。
5. **`SERIALIZABLE`（串行化）**：读也加共享锁，吞吐极低，仅极个别强一致对账或特殊场景考虑。

**底层如何生效**：当 Spring 指定的隔离级别不是 `DEFAULT` 时，`DataSourceTransactionManager.doBegin()` 会在拿到 JDBC `Connection` 后记录旧隔离级别，并调用 **`con.setTransactionIsolation(level)`** 下发给数据库会话；事务结束归还连接池前再把旧隔离级别恢复回去，防止污染连接池里的复用连接。

**`readOnly = true` 的真实价值**：
- 对 **MySQL InnoDB**：驱动会下发 `SET TRANSACTION READ ONLY`，InnoDB 可以省略事务 ID（`trx_id`）分配和部分只读路径的锁/回滚段开销，同时拦截意外的写语句防止误改库；
- 对 **Hibernate / JPA**：跳过整个脏数据检测（Dirty Checking）快照对比，大幅省 CPU 和内存；
- 对 **读写分离中间件/自定义路由数据源**：可以据此标识把只读查询路由到从库。

### @Transactional的失效场景

> 💡 **面试官：`@Transactional` 注解在哪些场景下会失效（事务没开启，或者出异常没回滚）？能按底层原因系统说完吗？**

这是 Spring 面试**必考中的必考**，按 **8 大实战失效场景**完整覆盖，绝不留死角：

| 序号 | 失效场景 | 底层精准原因 | 解决方案 |
| - | - | - | - |
| 1 | **同类内部 `this` 自调用** | `this.methodB()` 绕开了 AOP 代理对象，压根没走 `TransactionInterceptor` | 拆分到新 Service Bean（最推荐）、`@Lazy` 自注入、`ObjectProvider` 或 `AopContext.currentProxy()` |
| 2 | **方法非 `public` 或 `final` / `static`** | `AbstractFallbackTransactionAttributeSource.computeTransactionAttribute()` 默认检查 `Modifier.isPublic()`，非 `public` 直接返回 `null` 跳过事务；`final`/`static` 无法被 CGLIB 重写 | 改为普通 `public` 实例方法 |
| 3 | **异常被 `try-catch` 吞掉未抛出** | `TransactionInterceptor` 只有捕获到目标方法向外抛出的异常才会触发回滚；自己 `catch` 住相当于“正常返回”，代理照常 `commit` | 要么在 `catch` 里重新抛出异常；要么显式调用 `TransactionAspectSupport.currentTransactionStatus().setRollbackOnly()` 手动标回滚 |
| 4 | **`rollbackFor` 未覆盖受检异常（Checked Exception）** | Spring 默认回滚规则 `DefaultTransactionAttribute.rollbackOn()` 只对 **`RuntimeException` 和 `Error`** 返回 `true`！抛出 `IOException`、`SQLException` 或自定义 `extends Exception` 业务受检异常时，**事务默认直接提交不回滚**！ | **团队代码规范强制统一写 `@Transactional(rollbackFor = Exception.class)`** |
| 5 | **方法内开启多线程 / `@Async` 异步执行** | 事务连接绑定在当前主线程的 `TransactionSynchronizationManager` 的 **`ThreadLocal`** 里；子线程拿不到主线程的连接上下文，会另借新连接并独立自动提交，主线程回滚绝不会回滚子线程，子线程报错主线程也感知不到！ | 严禁把强一致 DB 写分散到异步子线程；确需并发编排需用分布式/补偿机制，或把 DB 写入收口回主线程统一提交 |
| 6 | **类未被 Spring 容器托管** | 没加 `@Service`/`@Component`、包路径没被 `@ComponentScan` 扫到、或手动 `new` 创建对象，容器里根本没有代理 | 确认 Bean 已正确注册且通过容器注入调用 |
| 7 | **底层数据库表引擎不支持事务** | 例如 MySQL 误建了 `MyISAM` 表（不支持事务与回滚），Spring 代理虽发了 `ROLLBACK` 命令但数据库直接忽略 | 统一使用 `InnoDB` 引擎 |
| 8 | **事务传播行为配置错误** | 误配了 `NOT_SUPPORTED`（挂起事务非事务执行）、`NEVER` 或在无外层事务时配了 `SUPPORTS` | 按需检查 `propagation` 配置，默认 `REQUIRED` |

> 🔎 **追问：为什么 Spring 默认只回滚 `RuntimeException` 和 `Error`，不回滚 Checked Exception？**

这是沿袭早期 EJB / Java 规范的设计哲学：Spring 认为 **`RuntimeException` 和 `Error` 属于不可预期的程序 Bug 或系统故障**，必须立刻回滚保护数据；而 **Checked Exception（受检异常）属于调用方可在预期内恢复处理的“业务分支信号”**，不一定代表必须回滚。但在现代 Java 业务开发中，这个默认规则反而成了头号事故诱因，所以阿里巴巴 Java 开发手册等规范都明确要求**必须显式指定 `rollbackFor = Exception.class`**。

### 事务的最佳实践

> 💡 **面试官：线上为什么最怕“大事务 / 长事务”？如果一个下单方法里既要调外部风控 HTTP 接口、又要查 Redis、又要写 3 张数据库表、最后还要发 MQ，你会怎么改造避免长事务？**

**线上大事务（长事务）的 4 大杀伤力**：
1. **打爆数据库连接池**：整个 HTTP/RPC 耗时几百毫秒甚至几秒期间一直死占着一条 DB 连接不释放，稍微来点流量连接池瞬间耗尽；
2. **拉长行锁 / 间隙锁持有时间**：InnoDB 的行锁要一直等到事务 `commit` 才释放，长事务会像路障一样堵死所有更新同一热点行（如商品库存、商户余额）的并发请求，极易诱发死锁雪崩；
3. **拖垮主从同步延迟与 Undo Log 膨胀**：长事务积压大量未清理的 MVCC 历史版本，导致磁盘与内存暴涨，提交瞬间集中刷大量 Binlog 引发从库延迟飙升；
4. **锁超时与事务回滚成本极高**：耗时过长触发 `lock_wait_timeout` 或网络抖动回滚时，回滚几十万行本身就会卡死数据库。

#### 生产级改造方案一：用编程式 `TransactionTemplate` 精准缩小事务粒度

不要无脑在入口方法上甩一个 `@Transactional` 把 RPC 和 IO 全包进去！把**纯外部耗时调用（风控 RPC、参数校验、只读预查）挪到事务外**，只用 **`TransactionTemplate`** 精确包裹那几毫秒的纯 DB 写操作：

```java
@Service
@RequiredArgsConstructor
public class OrderCreateService {

    private final RiskRpcClient riskRpcClient;
    private final OrderMapper orderMapper;
    private final StockMapper stockMapper;
    private final TransactionTemplate transactionTemplate;
    private final ApplicationEventPublisher eventPublisher;

    public Long createOrder(OrderCmd cmd) {
        // 1. 事务外执行耗时远程调用：绝不占数据库连接！
        riskRpcClient.checkRisk(cmd.getUserId(), cmd.getAmount());

        // 2. 编程式事务仅包裹极短的纯 DB 写操作（毫秒级持连接与持锁）
        Long orderId = transactionTemplate.execute(status -> {
            int updated = stockMapper.deduct(cmd.getSkuId(), cmd.getCount());
            if (updated == 0) {
                throw new BizException("库存不足");
            }
            OrderEntity order = OrderEntity.from(cmd);
            orderMapper.insert(order);

            // 3. 发布事务绑定事件（等 DB 真正提交成功后再发 MQ / 删缓存！）
            eventPublisher.publishEvent(new OrderCreatedEvent(order.getId()));
            return order.getId();
        });

        return orderId;
    }
}
```

#### 生产级改造方案二：用 `@TransactionalEventListener(AFTER_COMMIT)` 杜绝“事务还没提交，MQ 消费者先来查库查不到”

> 🔎 **追问：如果把发 MQ 或删 Redis 缓存直接写在事务提交前，会出什么线上 Bug？怎么优雅解决？**

**经典竞态事故**：你在事务方法倒数第二行发了 MQ 消息，MQ 速度极快，消费者 2 毫秒后就来查订单表——可此时外层 DB 事务还没 `commit`（或者下一行突然抛异常回滚了），消费者查不到数据直接报错，或者消费了一条根本不存在的“幽灵订单”！删 Redis 缓存同理，事务没提交就删缓存，并发读请求立刻把旧值重新塞回缓存导致脏数据。

**标准解法**：利用 Spring 提供的事务同步回调——要么手写 `TransactionSynchronizationManager.registerSynchronization()` 重写 `afterCommit()`，要么更优雅地使用 **`@TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)`**：

```java
@Component
@RequiredArgsConstructor
public class OrderEventListener {
    private final MqProducer mqProducer;

    // 只有外层 DB 事务真正 commit 成功后才会触发！如果回滚则完全不执行
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void onOrderCreated(OrderCreatedEvent event) {
        mqProducer.sendOrderCreated(event.getOrderId());
    }
}
```
（面试加分提示：如果 `afterCommit` 监听方法本身还要写库，务必加上 `@Transactional(propagation = Propagation.REQUIRES_NEW)`，因为此时外层事务已经提交结束了，默认 `REQUIRED` 无法提交新改动；若对投递绝对不丢有极致要求，则直接采用同库事务的“本地消息表”方案。）

## 06 Spring自动装配

Spring Boot 自动装配是所有 Java 面试的 Top 级必考点。高频榜会用三分钟讲完 `@EnableAutoConfiguration` → 读清单 → 条件过滤的主干；而在这里，我们要把面试官最爱继续追杀的 **4 个深水区**彻底讲透：**两条独立扫描路径、清单从 `spring.factories` 到 `AutoConfiguration.imports` 的演进、编译期元数据 + ASM 无加载预筛原理，以及为什么 `@ConditionalOnMissingBean` 永远不会抢在用户自定义 Bean 前面生效！**

### SpringBoot的核心注解

> 💡 **面试官：`@SpringBootApplication` 里到底包了哪三个注解？为什么一定要分清 `@ComponentScan` 和 `@EnableAutoConfiguration`？**

`@SpringBootApplication` 是一个核心组合注解，拆开由三大核心能力组成，**最重要的是在架构上明确分清两条互不干扰的 Bean 注册路径**：

```java
@SpringBootConfiguration   // 1. 标识当前启动类本身是一个 @Configuration 配置类
@EnableAutoConfiguration   // 2. 路径 B：开启第三方 Starter 自动装配（并隐含 @AutoConfigurationPackage）
@ComponentScan             // 3. 路径 A：扫描当前启动类所在包及子包下的业务组件
public @interface SpringBootApplication { ... }
```

- **路径 A（`@ComponentScan`）**：扫的是**你自己写的业务工程代码**（启动类同级包及所有子包下的 `@Controller`、`@Service`、`@Repository`、`@Component`、`@Configuration`）。这也是为什么启动类必须放在根包（如 `com.company.app`）下，防止同级其他业务包扫漏。
- **路径 B（`@EnableAutoConfiguration`）**：负责加载**类路径下所有外部 Jar / Starter 里的基础设施自动配置类**（如数据源、MyBatis、Redis、Tomcat、Jackson 等）。此外它头上还挂着一个容易被忽略的注解 **`@AutoConfigurationPackage`**，通过 `AutoConfigurationPackages.Registrar` 把启动类所在的根包路径注册进容器，供 JPA 实体扫描、MyBatis Mapper 自动扫描等第三方框架作为默认扫描基路径。

### 自动配置的原理

> 💡 **面试官：把 Spring Boot 自动装配从 `@EnableAutoConfiguration` 到最终 Bean 进容器的完整源码链路讲一遍——重点说明清单版本演进、上百个配置类为什么不会拖慢启动、以及 `@ConditionalOnMissingBean` 为什么不会抢在用户自定义 Bean 前面执行？**

```mermaid
flowchart TD
    A["@SpringBootApplication 启动"] --> B["路径 A: @ComponentScan 解析并注册所有用户业务 BeanDefinition"]
    A --> C["路径 B: @EnableAutoConfiguration -> @Import(AutoConfigurationImportSelector)"]
    C --> D["因为实现 DeferredImportSelector，刻意延迟挂起"]
    B --> E["确认所有用户自定义配置与 BeanDefinition 已全部解析完毕"]
    D --> E
    E --> F["执行 getAutoConfigurationEntry(): 读取 AutoConfiguration.imports 清单"]
    F --> G["去重 + 排除 exclude 配置类"]
    G --> H["阶段一快速预筛: 查编译期 spring-autoconfigure-metadata.properties 砍掉 80%+ 候选"]
    H --> I["阶段二精细条件评估: ASM 读取字节码评估 @ConditionalOnClass / @ConditionalOnMissingBean 等"]
    I --> J["仅将通过条件的自动配置类与 BeanDefinition 注册进容器"]
```

把这条源码主线拆成 **4 个最能镇住面试官的核心原理点**：

#### 1. 自动配置清单的 3 个版本演进（Spring Boot 2.x → 2.7 → 3.0）
`@EnableAutoConfiguration` 通过 `@Import(AutoConfigurationImportSelector.class)` 导入选择器，调用 `getCandidateConfigurations()` 扫描类路径下所有 Jar 包里的候选自动配置清单：
- **Spring Boot 2.7 之前**：通过 `SpringFactoriesLoader` 读取所有 Jar 包里的 `META-INF/spring.factories`（键为 `org.springframework.boot.autoconfigure.EnableAutoConfiguration`）。缺点是 `spring.factories` 里混杂了监听器、初始化器等十几种扩展点，每次读取解析不够纯粹，也不利于 AOT 编译静态分析。
- **Spring Boot 2.7**：引入全新专用清单路径 **`META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports`**（每行一个全限定类名），同时保留 `spring.factories` 向下兼容并标记废弃，同时推出专属注解 `@AutoConfiguration`（自带 `proxyBeanMethods = false`）。
- **Spring Boot 3.0 起**：**彻底移除 `spring.factories` 对自动配置类的加载支持**，全面统一通过 `ImportCandidates.load(AutoConfiguration.class, classLoader)` 只读取 `AutoConfiguration.imports`！

#### 2. 上百个候选配置类，为什么启动时不会全加载进 JVM 导致卡死或 `NoClassDefFoundError`？
`spring-boot-autoconfigure` 单个 Jar 里就有 140 多个自动配置类，如果全部用 `ClassLoader.loadClass()` 反射加载再判断条件，一方面极拖慢启动速度，另一方面缺依赖的类一加载就会直接爆 `NoClassDefFoundError`。Spring Boot 用了**两重黑科技**解决：
1. **编译期元数据表预筛（`AutoConfigurationImportFilter`）**：官方 Starter 在编译打包时，通过注解处理器 `spring-boot-autoconfigure-processor` 自动生成一份纯文本索引文件 **`META-INF/spring-autoconfigure-metadata.properties`**，里面提前抄好了每个自动配置类的 `@ConditionalOnClass`、`@ConditionalOnBean` 等条件。启动筛选时，`OnClassCondition` 等过滤器先直接读这份文本 Map 比对类路径，**连 `.class` 文件都不用碰，瞬间把 80% 以上没引依赖的配置类直接过滤掉**！
2. **ASM 字节码元数据读取（`SimpleMetadataReader`）**：对通过预筛留下来的候选类，Spring 也不是直接 `Class.forName()` 把类加载进 JVM，而是通过内置的 **ASM 字节码解析器**直接像读普通二进制文件一样解析 `.class` 常量池里的注解元数据（`AnnotationMetadata`）！这样既极快、又不触发类的初始化和静态代码块，完美规避 `ClassNotFoundException` / `NoClassDefFoundError`。

#### 3. 核心深挖：为什么 `@ConditionalOnMissingBean` 永远不会抢在用户自定义 Bean 前面生效？

> 🔎 **追问：假设我自己写了个 `@Configuration` 定义了自定义 `RedisTemplate`，Spring Boot 也有 `RedisAutoConfiguration` 上标了 `@ConditionalOnMissingBean(name = "redisTemplate")`——万一自动配置先扫描到了，我的 Bean 还没注册进去，它不就抢先创建默认的了吗？底层是怎么保证时序绝对不乱的？**

全靠 **`AutoConfigurationImportSelector` 实现的是 `DeferredImportSelector`（延迟导入选择器）**，而不是普通的 `ImportSelector`！

对照 `ConfigurationClassParser.parse()` 源码的执行顺序：
1. **第一阶段（常规解析）**：`ConfigurationClassParser` 会先把启动类以及通过 `@ComponentScan`、普通 `@Import`、内部配置类等路径发现的**全部用户自定义 `@Configuration` 类解析完毕**，并立刻把用户定义的 `@Bean` 全部注册为 `BeanDefinition` 放进 `BeanDefinitionRegistry` 里；
2. **延迟队列挂起**：在解析 `@EnableAutoConfiguration` 遇到 `AutoConfigurationImportSelector` 时，框架检测到它实现了 `DeferredImportSelector` 接口，**并不会立刻执行它**，而是把它先放进 **`deferredImportSelectorHandler`** 延迟队列里存起来；
3. **第二阶段（兜底导入）**：直到**所有常规用户配置类 100% 解析注册完成**之后，`ConfigurationClassParser` 才在末尾统一调用 `deferredImportSelectorHandler.process()`，此时才真正触发自动配置类的加载、`@AutoConfigureBefore` / `@AutoConfigureAfter` 排序以及 `@ConditionalOnMissingBean` 条件判断！

因此，等到 `RedisAutoConfiguration` 来检查“容器里有没有用户定义的 `redisTemplate`”时，用户自己的 `BeanDefinition` 早已稳稳躺在容器注册表里了，自动配置必然乖乖让位——这就是 Spring Boot **“约定优于配置，但永远允许用户覆盖”**的底层源码铁律！

#### 4. 手写一个自定义 Starter 的标准四步

> 🔎 **追问：如果公司让你封装一套内部通用组件（比如统一脱敏或内部 SDK 客户端）做成 Spring Boot Starter，完整怎么做？命名有什么讲究？**

先说**命名规范**（面试官很喜欢考这个细节）：
- **Spring Boot 官方 Starter**：`spring-boot-starter-xxx`（如 `spring-boot-starter-web`、`spring-boot-starter-data-redis`）；
- **第三方 / 公司内部自定义 Starter**：**`xxx-spring-boot-starter`**（如 `mybatis-spring-boot-starter`、`audit-spring-boot-starter`）。

工程落地四步（大型 Starter 常拆成 `xxx-spring-boot-autoconfigure` 放核心逻辑 + `xxx-spring-boot-starter` 仅做依赖聚合空壳；内部轻量组件可合为一个模块）：

**第一步：引入 `spring-boot-autoconfigure`（及可选元数据处理器）**
```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-autoconfigure</artifactId>
</dependency>
```

**第二步：编写配置属性绑定类（`@ConfigurationProperties`）**
```java
@ConfigurationProperties(prefix = "company.audit")
public class AuditProperties {
    private boolean enabled = true;
    private String appName = "default-app";
    // getter / setter
}
```

**第三步：编写自动配置类（Spring Boot 3 规范用 `@AutoConfiguration`，自带 `proxyBeanMethods = false`）**
```java
@AutoConfiguration
@ConditionalOnClass(AuditClient.class)
@EnableConfigurationProperties(AuditProperties.class)
@ConditionalOnProperty(prefix = "company.audit", name = "enabled", havingValue = "true", matchIfMissing = true)
public class AuditAutoConfiguration {

    @Bean
    @ConditionalOnMissingBean // 给业务方留出自定义覆盖口子
    public AuditClient auditClient(AuditProperties properties) {
        return new AuditClient(properties.getAppName());
    }
}
```

**第四步：注册自动配置清单**
在 `src/main/resources/META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports` 中写入：
```text
com.company.audit.autoconfigure.AuditAutoConfiguration
```
（若需兼容 Spring Boot 2.6 及以下老项目，同时保留一份 `META-INF/spring.factories` 即可。）

### 条件注解

> 💡 **面试官：Spring Boot 常用的 `@Conditional` 派生条件注解有哪些？自动配置类之间如果彼此有依赖顺序怎么控制？**

所有 `@ConditionalOnXxx` 底层都是元注解 `@Conditional(XxxCondition.class)`，实现 Spring 的 `Condition` 接口（核心实现大多继承自 `SpringBootCondition`）：

| 条件注解 | 生效条件 | 典型实战场景 |
| - | - | - |
| `@ConditionalOnClass` | 类路径中**存在**指定字节码类 | 引了 Redis/Kafka Jar 包才激活对应自动配置 |
| `@ConditionalOnMissingClass` | 类路径中**不存在**指定类 | 低版本或缺失特定库时的降级方案 |
| `@ConditionalOnBean` | 容器中**已存在**指定类型/名称的 Bean | 依赖上游基础 Bean 就绪后再装配增强组件 |
| `@ConditionalOnMissingBean` | 容器中**不存在**指定 Bean | **最核心的“用户自定义优先覆盖”开关** |
| `@ConditionalOnProperty` | 配置文件中指定属性存在且匹配期望值 | 功能总开关（如 `enabled=true`、`matchIfMissing=true`） |
| `@ConditionalOnWebApplication` / `NotWeb` | 当前是 / 不是 Web 应用（还可细分为 `SERVLET` / `REACTIVE`） | 区分 MVC 与 WebFlux 自动装配 |
| `@ConditionalOnExpression` | 指定 SpEL 表达式求值为 `true` | 多条件组合判断 |

**自动配置类之间的排序控制**：
如果自动配置类 A 依赖自动配置类 B 先注册某个 Bean（例如 `MyBatisAutoConfiguration` 必须等 `DataSourceAutoConfiguration` 配好数据源之后再评估 `@ConditionalOnSingleCandidate(DataSource.class)`），可以通过：
- Spring Boot 3 写法：`@AutoConfiguration(after = DataSourceAutoConfiguration.class)` 或 `before = ...`
- Spring Boot 2 写法：`@AutoConfigureAfter` / `@AutoConfigureBefore` / `@AutoConfigureOrder`

> 🔎 **追问：如果我只想覆盖某一个自动配置 Bean（比如自定义 `RedisTemplate` 序列化方式），或者彻底关闭某个官方自动配置，分别怎么写？**

- **覆盖单个 Bean**：直接在自己项目的 `@Configuration` 里用 `@Bean` 声明一个自定义 `RedisTemplate`。借助上面讲的 `DeferredImportSelector` 时序保证，你的 Bean 会先注册，`RedisAutoConfiguration` 上的 `@ConditionalOnMissingBean` 检测到已存在后自动退让。
- **彻底排除某个自动配置类**：在启动类写 `@SpringBootApplication(exclude = DataSourceAutoConfiguration.class)`，或者在 `application.yml` 中配置 `spring.autoconfigure.exclude`（适合非启动类强依赖或按环境动态开关，如无 DB 网关服务排除数据源自动装配）。

### 配置文件的加载

> 💡 **面试官：Spring Boot 外部化配置的加载优先级是怎样的？在代码里读取配置推荐 `@Value` 还是 `@ConfigurationProperties`？**

Spring Boot 统一通过 **`Environment`**（内部维护有序的 `MutablePropertySources` 链表）管理所有配置来源，**排在前面的高优先级源会覆盖后面的低优先级源**。线上最常打交道的优先级从高到低如下：

1. **命令行参数**（`java -jar app.jar --server.port=8081`）——临时紧急覆写最高优；
2. **Java 系统属性**（JVM `-Dserver.port=8081`）；
3. **操作系统环境变量**（容器 K8s `env` 注入非常常用，支持松散绑定如 `SERVER_PORT` 自动映射 `server.port`）；
4. **Jar 包外部配置文件**：先当前目录 `/config` 子目录，再当前目录根路径（且**带 Profile 的 `application-{profile}.yml` 高于通用 `application.yml`**）；
5. **Jar 包内部 Classpath 配置文件**：先 `classpath:/config/`，再 `classpath:/`（同样带 Profile 高于通用文件）；
6. **`@PropertySource` 指定的属性文件**；
7. **`SpringApplication.setDefaultProperties` 默认兜底属性**。

（注：Spring Boot 2.4 起引入了 `ConfigData` 新机制，支持用 `spring.config.import` 声明式接入 Nacos/Apollo/外部目录配置，且同文件内多文档块按从上到下覆盖，更加直观。）

**读取配置三种方式对比**：

| 对比维度 | `@Value` | `@ConfigurationProperties`（推荐） | `Environment.getProperty()` |
| - | - | - | - |
| 注入方式 | 单个字段逐个注入 | **批量强类型映射**为配置对象 | 编码式按 key 动态读取 |
| 松散绑定（`my-name` ↔ `myName`） | 不支持（必须精确匹配 key） | **原生支持** | 不支持 |
| 复杂结构（List / Map / 嵌套对象） | 非常难写 | **原生丝滑绑定** | 需手动解析 |
| SpEL 表达式（如算术/调静态方法） | **支持**（`#{...}`） | 不支持 | 不支持 |
| JSR-303 启动期参数校验 | 不支持 | **配合 `@Validated` 启动期自动校验防配错上线** | 需手写校验 |

**结论**：成组业务配置或封装 Starter **一律优先用 `@ConfigurationProperties` + `@Validated`**；只需要临时读一两个独立开关或用到 SpEL 表达式时再用 `@Value`。

### SpringBoot的启动流程

> 💡 **面试官：敲下 `SpringApplication.run(App.class, args)` 之后，Spring Boot 底层经历了哪些核心步骤？内嵌 Tomcat 是在哪一步起起来的？Fat Jar 为什么能直接 `java -jar` 运行？**

整个启动过程分为**构造 `SpringApplication`** 与 **执行 `run()`** 两大阶段：

```mermaid
flowchart TD
    A["1. new SpringApplication(): 推断 WebApplicationType，加载 Initializer 与 Listener，推断主类"] --> B["2. run() 启动计时与 SpringApplicationRunListeners 发布 starting 事件"]
    B --> C["3. prepareEnvironment(): 加载命令行/环境变量/application.yml 等所有配置源"]
    C --> D["4. createApplicationContext(): 按应用类型创建容器 (如 AnnotationConfigServletWebServerApplicationContext)"]
    D --> E["5. prepareContext(): 关联环境、执行 Initializer、加载主启动类 BeanDefinition"]
    E --> F["6. refreshContext() 核心刷新: 扫业务 Bean + 延迟自动装配 + 注册后置处理器"]
    F --> G["7. onRefresh(): 通过 ServletWebServerFactory 创建内嵌 Tomcat (尚未开放端口)"]
    G --> H["8. finishBeanFactoryInitialization(): 实例化所有非懒加载业务单例 Bean"]
    H --> I["9. finishRefresh(): 启动内嵌 Tomcat 监听端口，开始对外服务"]
    I --> J["10. callRunners(): 依次执行 ApplicationRunner 与 CommandLineRunner，启动完成"]
```

**面试官最容易追问的 3 个硬核点位**：
1. **内嵌 Tomcat 创建与启动是分两步的（不是在 `onRefresh` 就开始接流量！）**：
   - 在 `refresh()` 里的 **`onRefresh()`** 阶段，会从容器拿到 `TomcatServletWebServerFactory`，调用 `getWebServer()` **创建并初始化内嵌 Tomcat 实例**，但此时 Connector 还没真正对外放开请求（防止业务 Bean 还没初始化完就有流量打进来报错）；
   - 等到 `finishBeanFactoryInitialization()` 把全部单例 Bean 初始化完毕后，在 **`finishRefresh()`** 阶段通过 `WebServerStartStopLifecycle` 才真正触发 **`webServer.start()`** 绑定端口、放行外部 HTTP 请求！
2. **Fat Jar 为什么能直接 `java -jar app.jar` 跑起来？（嵌套 Jar 类加载原理）**：
   标准的 JDK `java -jar` 本身**不支持**直接加载 Jar 包里面再嵌套的 Jar 包（`BOOT-INF/lib/*.jar`）。`spring-boot-maven-plugin` 打包时做了两件事：
   - 把项目编译类放进 `BOOT-INF/classes/`、所有第三方依赖放进 `BOOT-INF/lib/`，并在 `MANIFEST.MF` 中把 `Main-Class` 改写成 Spring Boot 的引导启动类 **`JarLauncher`**（而你真正的主类被记在 `Start-Class` 里）；
   - 执行 `java -jar` 时先跑 `JarLauncher`，它会创建自定义类加载器 **`LaunchedURLClassLoader`**（Spring Boot 3.2 起重构升级为性能更好的 `LaunchedClassLoader`），能直接按偏移量读取 Fat Jar 内部的嵌套 Jar 字节码，再反射调用 `Start-Class` 的 `main()` 方法启动整个应用。
3. **启动后初始化逻辑怎么挂钩子**：推荐实现 **`ApplicationRunner`**（拿到解析好的 `ApplicationArguments`）或 **`CommandLineRunner`**，它在容器刷新完毕、所有 Bean 和代理均已就绪后执行，适合做缓存预热、定时校验等。

### SpringBoot的优势

> 💡 **面试官：相比传统 Spring MVC + XML 时代，Spring Boot 到底解决了哪些工程痛点？它和 Spring Cloud 是什么关系？**

总结为四个直击痛点的工程价值：
1. **约定优于配置 + 自动装配**：彻底告别动辄上千行的 XML 样板配置，引入对应 Starter 即可开箱即用，同时靠 `@ConditionalOnMissingBean` 与外部化配置保留 100% 定制自由度。
2. **内嵌 Web 容器 + Fat Jar 标准化交付**：把 Tomcat/Undertow/Jetty 收进应用进程，一个可独立执行的 Jar 包直接丢进 Docker 镜像就能跑，极大契合云原生和 CI/CD。
3. **Starter 生态与统一依赖版本治理**：通过 `spring-boot-dependencies` BOM 锁死上百个主流组件兼容版本，避免依赖冲突地狱。
4. **生产就绪（`Actuator`）**：原生内置健康探针（`/actuator/health/liveness` & `readiness` 直接对接 K8s）、指标暴露（Prometheus / Micrometer）、线程/堆 Dump 等可观测端点。

**与 Spring Cloud 的关系**：**Spring Boot 负责把“单个微服务”建得又快又稳**；**Spring Cloud 建立在 Spring Boot 之上，负责把“成百上千个微服务”连成分布式治理体系**（涵盖服务注册发现与配置中心如 Nacos、API 网关 Gateway、声明式调用 OpenFeign、限流熔断 Sentinel、分布式事务 Seata 等）。

### SpringBoot 如何优雅停机

> 💡 **面试官：线上发布发版重启服务时，怎么保证不丢正在执行的请求、不让用户看到 502？Spring Boot 的优雅停机具体怎么配、线上完整链路要注意什么？**

优雅停机（Graceful Shutdown）的核心目标只有一句话：**“先摘掉入口流量不再接新请求，给正在跑的在途请求和后台任务一段缓冲窗口把活干完，再安全释放连接池与进程。”**

#### 1. Spring Boot 自身配置（2.3+ 原生支持）
```yaml
server:
  shutdown: graceful # 默认 immediate（立刻强杀）；改为 graceful 开启优雅停机
spring:
  lifecycle:
    timeout-per-shutdown-phase: 30s # 最大等待缓冲期，超时未结束再强制关闭
```
开启后收到 **`SIGTERM`**（`kill -15`，注意千万不能用 `kill -9`！）信号时：
- 内嵌 Web 容器（Tomcat/Undertow/Jetty）会立刻暂停接收新网络请求（新请求直接拒绝或返回 503）；
- 允许已经进入系统的在途请求继续执行，直到全部完成或达到 `30s` 宽限期；
- 随后才进入容器 `close()` 阶段，依次触发 `@PreDestroy` / `DisposableBean` 关闭资源。

#### 2. 真实生产 K8s + 微服务环境下的完整“无损下线”链路
单开 `server.shutdown=graceful` 远远不够！线上发布不出现瞬间 502，必须把**全链路四道关**连起来：
1. **第一关（先摘流，再发停机信号）**：在 Kubernetes 里，Pod 收到 `SIGTERM` 和网关/注册中心（Nacos/Endpoints）感知下线是**并行异步**的！如果进程立刻停收请求，上游调用方本地缓存里还没来得及刷新服务列表，接下来几秒打过来的流量就会直接报 `Connection Refused`！标准做法是配 K8s **`preStop` 钩子**：先调接口把自身从注册中心注销（或将 Readiness 探针置为 `OUT_OF_SERVICE`），再 `sleep 10~15s` 等上游路由表全部刷新完，最后才让容器收到 `SIGTERM` 进入 Spring 优雅停机（同时确保 K8s 的 `terminationGracePeriodSeconds` 大于 `preStop sleep + 30s`）。
2. **第二关（Web 在途请求排空）**：由 `server.shutdown=graceful` 兜底跑完当前 HTTP 请求。
3. **第三关（自定义业务线程池排空）**：Spring 管理的 `ThreadPoolTaskExecutor` 必须显式配置 `setWaitForTasksToCompleteOnShutdown(true)` 和 `setAwaitTerminationSeconds(30)`，避免进程先关了导致异步线程里正在写库或发通知的任务被腰斩。
4. **第四关（MQ 消费者停拉 & 连接池释放）**：先停止 MQ 消费者拉取新消息、等正在消费的批次 `ACK` 完毕，最后再关闭数据库连接池与 Redis 连接。

### Spring6.0 新特性

> 💡 **面试官：Spring 6.0 和 Spring Boot 3.0 已经是大版本主流了，你了解这一代核心做了哪些架构级升级吗？**

Spring Framework 6.0 与 Spring Boot 3.0 是一次面向现代 Java 与云原生时代的跨代升级，面试里挑最实在的 **5 个核心演进**讲透就很加分：

1. **全面拥抱 JDK 17+ 基线与虚拟线程准备**：最低要求 Java 17（支持 Record、模式匹配、文本块等现代语法），Spring Boot 3.2 起通过一行配置 `spring.threads.virtual.enabled=true` 即可在 JDK 21 下为内嵌 Tomcat 与异步任务无缝启用**虚拟线程**，极大提升高 IO 并发吞吐。
2. **命名空间全面迁移 `javax.*` → `jakarta.*`**：因 Oracle 将 Java EE 移交 Eclipse 基金会改为 Jakarta EE，所有 `javax.servlet`、`javax.persistence`、`javax.validation`、`javax.annotation`（含 `@Resource`、`@PostConstruct`）全部改为 `jakarta.*`，这也是老项目从 Boot 2 升级到 Boot 3 最大的适配工作量。
3. **原生支持 AOT 编译与 GraalVM Native Image**：Spring 6 引入了完整的 **AOT（Ahead-Of-Time）预编译引擎**，把原本运行期做的类路径扫描、反射代理和自动配置筛选前移到构建期生成静态代码；配合 GraalVM 编译成原生可执行文件后，应用能实现**百毫秒级冷启动与极低内存占用**，非常契合 Serverless 与 K8s 极速弹性扩容（同时自动配置清单也为此彻底废弃 `spring.factories`，改用 `AutoConfiguration.imports`）。
4. **原生统一可观测性（`Observation API`）**：基于 Micrometer 2.x 与 OpenTelemetry 统一整合了 **Metrics（指标）+ Tracing（链路追踪）+ Logging**，一次埋点同时产出监控大盘与分布式 Trace，取代了过去 Spring Cloud Sleuth 的零散方案。
5. **现代 Web 实用增强**：
   - **声明式 HTTP 客户端（`@HttpExchange`）**：Spring 6 原生提供类似 OpenFeign 的声明式接口调用能力，可配合新的同步流式客户端 `RestClient`（Boot 3.2+）或 `WebClient` 使用，轻量级服务间调用不再强依赖外部组件；
   - **RFC 7807 标准错误响应（`ProblemDetail`）**：Spring MVC 内置支持国际标准的 REST 错误体格式，让全局异常响应结构更规范统一。
