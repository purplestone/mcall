import assert from 'assert';
import Mcall from '../src/index';
import { inflate } from 'zlib';

async  function main () {

    await baseDebounce();

    await definDebounce();
    await numDebounce();
    await numDebounceDelay();

    await throttle();

    await custom();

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
            assert.deepStrictEqual(checkOrder, ['task call 3']);
        }, 800);
        setTimeout(()=>{
            assert.deepStrictEqual(checkOrder, ['task call 3', 'task call 4']);
            
            assert.deepStrictEqual(aRunCase, [1, 2, 3, 4]);
            assert.deepStrictEqual(aExecCase, ['exec 3', 'exec 4']);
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
            assert.deepStrictEqual(checkOrder, ['task call 3']);
            resolve(true);
        }, 350);
        setTimeout(()=>{
            assert.deepStrictEqual(checkOrder, ['task call 3', 'task call 4']);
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

