# mcall

一个轻量级的函数调用管理工具，用于函数调用的防抖(Debounce)、节流(Throttle)和自定义调用控制。

## 安装

```bash
npm install mcall
```

### 基础防抖（默认模式）

```javascript
import Mcall from 'mcall';

// 创建一个默认的防抖任务
const task = new Mcall();

// 多次调用，只有最后一次会被执行
task(() => {
    console.log('执行任务1');
});
task(() => {
    console.log('执行任务2');
});

// log : 执行任务2
```


## 函数调用控制说明

    执行最后一个传入的函数或并行

| 类型      | 描述                          |
|-----------|-------------------------------|
| `delay`  | 防抖，按时间，默认300毫秒后执行      |
| `num`   | 防抖，按次数，默认1000毫秒后执行            |
| `batch` | 并行防抖，限制并行数            |
| `gap` | 节流，默认每200毫秒执行          |
| `wait` | 自定义，调用 .exec() 执行            |


## 使用示例

### 自定义延迟的防抖

```javascript
// 创建一个延迟100ms的防抖任务
const task = new Mcall({
    delay: 100
});

```

### 按次数控制

```javascript
// 创建一个按次数控制的任务，累积2次后执行
const task = Mcall({
    num: 2
});

task(() => console.log('第一次调用'));
task(() => console.log('第二次调用'));
task(() => console.log('第三次调用'));

// 手动触发执行
task.exec();
```

### 并行限制

```javascript
// 创建一个并行队列，保持固定的任务并行数量
const task = Mcall({
    batch: 2
});


task(() => new Promise(resolve=>setTimeout(() => resolve(console.log('第一次调用')), 1000)));
task(() => new Promise(resolve=>setTimeout(() => resolve(console.log('第二次调用')), 1000)));
task(() => new Promise(resolve=>setTimeout(() => resolve(console.log('第三次调用')), 1000)));


```


### 节流模式

```javascript
// 创建一个间隔300ms的节流任务
const task = new Mcall({
    gap: 300
});

// 密集调用，但每300ms只会执行一次
task(() => {
    console.log('节流执行1');
});
task(() => {
    console.log('节流执行2');
});
```

### 等待模式

```javascript
// 创建一个等待模式的任务
const task = new Mcall({
    type: 'wait'
});

// 添加多个任务，但不会立即执行
task(() => console.log('任务1'));
task(() => console.log('任务2'));

// 手动触发执行最后一个任务函数
task.exec();
```

## API

### 实例方法

```javascript
import Mcall from 'mcall';
const task = new Mcall(opt:McallOpt);
```

### 选项说明

```javascript
type McallOpt = {
    type?: 'delay' | 'num' | 'gap' | 'wait' | 'batch';
    delay?: number;  // 延迟时间（毫秒）
    batch?: number;  // 并行数
    num?: number;    // 累积次数
    gap?: number;    // 节流间隔（毫秒）
    onExec?: Function; // 执行函数事件回调
    onRun?: Function; // 添加队列事件回调
    onEnd?: Function; // 并行队列完成事件回调
}
```
- `task(fn: Function)`: 添加执行函数 (同：task.run())
- `task.run(fn: Function)`: 添加执行函数
- `task.exec()`: 手动触发执行
- `task.clear()`: 清除任务
- `task.close()`: 销毁实例
- `task.on(eventName: string, callback: Function)`: 事件监听 (eventName: 'run' | 'exec')


## 注意事项

- 默认模式为防抖模式，有调用后（延迟300毫秒）计时结束执行最后一个调用
- 在节流模式('gap')下，首次调用会立即执行,计时结束再执行最后一个（如果有第二次以上）调用
- 使用 `wait` 模式时，需要手动调用 `exec()` 触发执行
- 按次数('num')防抖模式下，默认 1000 毫秒后会执行，可设置 `delay` 为0或Infinity为取消延迟执行，未达成数量必须手动 exec()
- 可以通过 `close()` 方法销毁实例，取消事件和计时器

## 许可证

MIT

        