import assert from 'node:assert/strict';
import {analyzeTrendSignal,isDivergenceAllowedByMajorTrend} from '../src/strategies/trendStrategy';
import {buildMonteCarloProjection} from '../src/components/MonteCarloOverlay';
import type {Candle} from '../src/types/market';
function candle(i:number,close:number):Candle{return{time:i as Candle['time'],open:close-.03,high:close+.25,low:close-.25,close,volume:1,quoteVolume:1,isClosed:true}}
function trend(direction:1|-1):Candle[]{return Array.from({length:300},(_,i)=>candle(i,100+direction*i*.08+Math.sin(i*.71)*.18+Math.sin(i*.17)*.12))}
assert.equal(analyzeTrendSignal(trend(1).slice(0,120)).signal,null);
assert.equal(analyzeTrendSignal(trend(1)).trend,'bullish');
assert.equal(analyzeTrendSignal(trend(-1)).trend,'bearish');
assert.equal(isDivergenceAllowedByMajorTrend('bullish','LONG'),true);
assert.equal(isDivergenceAllowedByMajorTrend('bullish','SHORT'),false);
assert.equal(isDivergenceAllowedByMajorTrend('bearish','SHORT'),true);
assert.equal(isDivergenceAllowedByMajorTrend('bearish','LONG'),false);
assert.equal(isDivergenceAllowedByMajorTrend('neutral','LONG'),false);
const bars=trend(1),cl=bars.map(x=>x.close);let e=cl.slice(0,9).reduce((a,b)=>a+b,0)/9;for(let i=9;i<cl.length-1;i++)e=cl[i]*.2+e*.8;
const prev=bars[bars.length-2];prev.close=e-.12;prev.open=prev.close+.02;prev.high=prev.close+.07;prev.low=prev.close-.2;
const last=bars[bars.length-1];last.open=prev.close;last.close=prev.high+.2;last.high=last.close+.06;last.low=prev.close-.06;
assert.equal(analyzeTrendSignal(bars).signal?.side,'LONG');
const mc=buildMonteCarloProjection(trend(1),100,20,4);assert.ok(mc);assert.equal(mc?.median.length,21);assert.ok(mc?.lower.every((v,i)=>v<=mc.upper[i]));assert.deepEqual(mc?.median,buildMonteCarloProjection(trend(1),100,20,4)?.median);
console.log('Trend strategy and Monte Carlo tests passed.');
