import assert from 'assert';
import Mcall from '../src/index';

async  function main () {

    await baseDebounce();

    await definDebounce();
    await numDebounce();
    await numDebounceDelay();
    await longDebounce();
    await longDebounceNum();
    await longDebounceNumInfinity();

    await throttle();

    await custom();

    await batch();


}

main().then(()=>{
    console.log('end!');
});


function baseDebounce() {
    return new Promise(resolve=>{// 防抖(Debounce) 测试
        //@ts-ignore
        const task = new Mcall();
        const aRunCase:string[] = [];
        const aExecCase:string[] = [];
        
        task.on('run', (i:any)=>{
            aRunCase.push(i);
        });
        task.on('exec', (i:any)=>{
            aExecCase.push(i);
        });

        const checkOrder:string[] = [];
        task(()=>{
            checkOrder.push('task call 1');
        });
        setTimeout(() => {
            task(()=>{
                checkOrder.push('task call 2');
                return 'exec 2';
            });
            setTimeout(() => {
                task(()=>{
                    checkOrder.push('task call 3');
                    return 'exec 3';
                });
                setTimeout(() => {
                    task(()=>{
                        checkOrder.push('task call 4');
                        return 'exec 4';
                    });
                }, 400);
            }, 200);
        }, 200);
        setTimeout(()=>{
            assert.deepStrictEqual(checkOrder, ['task call 2', 'task call 3']);
        }, 800);
        setTimeout(()=>{
            assert.deepStrictEqual(checkOrder, ['task call 2', 'task call 3', 'task call 4']);
            
            assert.deepStrictEqual(aRunCase, [1, 2, 3, 4]);
            assert.deepStrictEqual(aExecCase, ['exec 2', 'exec 3', 'exec 4']);
            resolve(true);
        }, 1300);
    }).then(()=>{
        console.log('base test ok!');
    });
}

function definDebounce() {
    return new Promise(resolve=>{// 防抖(Debounce) 测试
        //@ts-ignore
        const task = Mcall({
            delay: 100
        });

        const checkOrder:string[] = [];
        task(()=>{
            checkOrder.push('task call 1');
        });
        setTimeout(() => {
            task(()=>{
                checkOrder.push('task call 2');
            });
            setTimeout(() => {
                task(()=>{
                    checkOrder.push('task call 3');
                });
                setTimeout(() => {
                    task(()=>{
                        checkOrder.push('task call 4');
                    });
                }, 200);
            }, 90);
        }, 90);
        setTimeout(()=>{
            assert.deepStrictEqual(checkOrder, ['task call 2', 'task call 3']);
            resolve(true);
        }, 350);
        setTimeout(()=>{
            assert.deepStrictEqual(checkOrder, ['task call 2', 'task call 3', 'task call 4']);
            resolve(true);
        }, 650);
    }).then(()=>{
        console.log('delay test ok!');
    });
}



function numDebounce() {
    return new Promise(resolve=>{// 防抖(Debounce) 测试 按次数
        //@ts-ignore
        const task = Mcall({
            num: 2
        });

        const checkOrder:string[] = [];
        task(()=>{
            checkOrder.push('task call 1');
        });
        setTimeout(() => {
            task(()=>{
                checkOrder.push('task call 2');
            });
        }, 90);
        setTimeout(() => {
            task(()=>{
                checkOrder.push('task call 3');
            });
        }, 180);
        setTimeout(() => {
            task(()=>{
                checkOrder.push('task call 4');
            });
        }, 1200);

        setTimeout(()=>{
            task.exec();
            assert.deepStrictEqual(checkOrder, ['task call 2', 'task call 3']);
            resolve(true);
        }, 300);
        setTimeout(()=>{
            assert.deepStrictEqual(checkOrder, ['task call 2', 'task call 3', 'task call 4']);
            resolve(true);
        }, 1300);
    }).then(()=>{
        console.log('num test ok!');
    });

}

function numDebounceDelay() {
   return new Promise(resolve=>{// 防抖(Debounce) 测试 按次数
        //@ts-ignore
        const task = Mcall({
            num: 2,
            delay: Infinity || null
        });

        const checkOrder:string[] = [];
        task(()=>{
            checkOrder.push('task call 1');
        });
        setTimeout(() => {
            task(()=>{
                checkOrder.push('task call 2');
            });
        }, 90);
        setTimeout(() => {
            task(()=>{
                checkOrder.push('task call 3');
            });
        }, 200);

        setTimeout(()=>{
            assert.deepStrictEqual(checkOrder, ['task call 2']);
            resolve(true);
        }, 1300);
    }).then(()=>{
        console.log('num no delay test ok!');
    });
 
}

function longDebounce() {
   return new Promise(resolve=>{// 防抖(Debounce) 测试 连续调用

        //@ts-ignore
        const task = Mcall({
            delay: 150
        });

        const checkOrder:number[] = [];
        (global as any).iStart = +new Date();
        
        task(()=>{
            checkOrder.push(1);
        });
        setTimeout(() => {
            task(()=>{
                checkOrder.push(2);
            });
        }, 100);
        setTimeout(() => {
            task(()=>{
                checkOrder.push(3);
            });
        }, 200);
        setTimeout(() => {
            task(()=>{
                checkOrder.push(4);
            });
        }, 400);
        setTimeout(() => {
            task(()=>{
                checkOrder.push(5);
            });
        }, 500);

        setTimeout(()=>{
            assert.deepStrictEqual(checkOrder, [2,3,5]);

            resolve(true);
        }, 820);
    }).then(()=>{
        console.log('num no delay test ok!');
    });
 
}

function longDebounceNum() {
   return new Promise(resolve=>{// 防抖(Debounce) 测试 连续调用按次数


        //@ts-ignore
        const task = Mcall({
            num: 4,
            delay: 100
        });

        const checkOrder:number[] = [];
        task(()=>{
            checkOrder.push(1);
        });
        setTimeout(() => {
            task(()=>{
                checkOrder.push(2);
            });
        }, 90);
        setTimeout(() => {
            task(()=>{
                checkOrder.push(3);
            });
        }, 180);
        setTimeout(() => {
            task(()=>{
                checkOrder.push(4);
            });
        }, 270);
        setTimeout(() => {
            task(()=>{
                checkOrder.push(5);
            });
        }, 360);
        setTimeout(() => {
            task(()=>{
                checkOrder.push(6);
            });
        }, 450);

        setTimeout(()=>{
            assert.deepStrictEqual(checkOrder, [4]);
        }, 480);
        setTimeout(()=>{
            assert.deepStrictEqual(checkOrder, [4, 6]);

            resolve(true);
        }, 580);
    }).then(()=>{
        console.log('num long debounceNum test ok!');
    });
 
}

function longDebounceNumInfinity() {
   return new Promise(resolve=>{// 防抖(Debounce) 测试 连续调用按次数


        //@ts-ignore
        const task = Mcall({
            num: 3,
            delay: Infinity
        });

        const checkOrder:number[] = [];
        task(()=>{
            checkOrder.push(1);
        });
        setTimeout(() => {
            task(()=>{
                checkOrder.push(2);
            });
        }, 90);
        setTimeout(() => {
            task(()=>{
                checkOrder.push(3);
            });
        }, 180);
        setTimeout(() => {
            task(()=>{
                checkOrder.push(4);
            });
        }, 270);
        setTimeout(() => {
            task(()=>{
                checkOrder.push(5);
            });
        }, 360);

        setTimeout(()=>{
            assert.deepStrictEqual(checkOrder, [3]);

            resolve(true);
        }, 1480);
    }).then(()=>{
        console.log('num long debounce num infinity test ok!');

    });
 
}


function custom() {
    return new Promise(resolve=>{// 自定义合并 测试
        //@ts-ignore
        const task = new Mcall({
            type: 'wait'
        });

        const checkOrder:string[] = [];
        task(()=>{
            checkOrder.push('task call 1');
        });
        task(()=>{
            checkOrder.push('task call 1');
        });
        task(()=>{
            checkOrder.push('task call 1');
        });
        task(()=>{
            checkOrder.push('task call 1');
        });
        task(()=>{
            checkOrder.push('task call 1');
        });
        task(()=>{
            checkOrder.push('task call 1');
        });
        setTimeout(() => {
            task(()=>{
                checkOrder.push('task call 2');
            });
        }, 440);

        setTimeout(()=>{
            task.exec();
            assert.deepStrictEqual(checkOrder, ['task call 2']);
            resolve(true);
        }, 1100);
    }).then(()=>{
        console.log('wait test ok!');
    });

    
}

function throttle() {
    return new Promise(resolve=>{// 节流(Throttle) 测试
        //@ts-ignore
        const task = new Mcall({
            gap: 300
        });

        const checkOrder:string[] = [];
        task(()=>{
            checkOrder.push('task call 0');
        });
        task(()=>{
            checkOrder.push('task call 1');
        });
        task(()=>{
            checkOrder.push('task call 1');
        });
        task(()=>{
            checkOrder.push('task call 1');
        });
        task(()=>{
            checkOrder.push('task call 1');
        });
        task(()=>{
            checkOrder.push('task call 1');
        });
        setTimeout(() => {
            task(()=>{
                checkOrder.push('task call 2');
            });
            task(()=>{
                checkOrder.push('task call 2');
            });
            task(()=>{
                checkOrder.push('task call 2');
            });
        }, 440);

        setTimeout(()=>{
            task.exec();
            assert.deepStrictEqual(checkOrder, ['task call 0', 'task call 1', 'task call 2']);
            resolve(true);
            setTimeout(()=>{
                task.close();
            }, 200);
        }, 600);
    }).then(()=>{
        console.log('gap test ok!');
    });
}


function batch() {
    return new Promise(resolve=>{// 异步并行 测试

        const checkOrder:string[] = [];
        const execOrder:any[] = [];
        const runOrder:any[] = [];

        const createTask = (id:any, delay:any) => () => new Promise(r => 
            setTimeout(() => {
                checkOrder.push(id);
                r(id);
            }, delay)
        );

        const tasks = [
            createTask(1, 1000),
            createTask(2, 2000),
            createTask(3, 500),
            createTask(4, 2500),
        ];

        const task = new Mcall({
            list: tasks,
            batch: 2,
            onExec: function(o:any){
                execOrder.push(o);
            },
            onRun: function(o:any, arg:any){
                runOrder.push([o, arg]);
            },
        });

        setTimeout(() => {
            assert.deepStrictEqual(checkOrder, []);
        }, 900);
        setTimeout(() => {
            assert.deepStrictEqual(checkOrder, [1,3]);
        }, 1800);
        setTimeout(() => {
            assert.deepStrictEqual(checkOrder, [1,3,2]);
        }, 2900);
        setTimeout(() => {
            assert.deepStrictEqual(checkOrder, [1,3,2,4]);
        }, 5500);

        setTimeout(() => {
            task.run(createTask(5, 800), 'a');
            task.run(createTask(6, 300), 'b');
            task.run(createTask(7, 1000), 'c');

            assert.deepStrictEqual(runOrder, [[5, 'a'],[6, 'b'],[7, 'c']]);
            setTimeout(resolve, 1000);
        }, 6200);
        setTimeout(() => {
            assert.deepStrictEqual(checkOrder, [1,3,2,4,6]);
        }, 6600);
        setTimeout(() => {
            assert.deepStrictEqual(execOrder, [1,3,2,4,6,5,7]);
        }, 7600);

    }).then(()=>{
        console.log('batch test ok!');
    });


}