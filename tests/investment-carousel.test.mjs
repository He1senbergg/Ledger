import test from 'node:test';
import assert from 'node:assert/strict';
import {swipePage} from '../finance/investment-carousel.mjs';
import {investmentCategoryTypes} from '../finance/investment-ui.mjs';

test('short purposeful category swipe advances without dragging half a card',()=>{
 for(const width of [240,300,390,600]){
  assert.equal(swipePage(1,-5,width,4),1);
  assert.equal(swipePage(1,-22,width,4),2);
  assert.equal(swipePage(1,22,width,4),0);
 }
});
test('retreating halfway along the gesture or crossing the start cancels',()=>{
 assert.equal(swipePage(1,29,300,4,60),1);
 assert.equal(swipePage(1,30,300,4,60),1);
 assert.equal(swipePage(1,31,300,4,60),0);
 assert.equal(swipePage(1,-24,300,4,60),1);
 assert.equal(swipePage(1,-30,300,4,-60),1);
 assert.equal(swipePage(1,-31,300,4,-60),2);
});
test('category swipe advances one card and has no wraparound or half-page state',()=>{
 assert.equal(swipePage(0,400,300,4),0);
 assert.equal(swipePage(3,-400,300,4),3);
 assert.equal(swipePage(0,-1500,300,4),1);
 assert.equal(swipePage(3,1500,300,4),2);
});
test('category help derives supported products and platforms from editor catalog',()=>{
 assert.deepEqual(investmentCategoryTypes('cn'),[{name:'红利低波',platforms:['支付宝','博时','场内']}]);
 assert.deepEqual(investmentCategoryTypes('us'),[
  {name:'标普500',platforms:['支付宝','博时','微众银行','场内']},
  {name:'纳斯达克100',platforms:['支付宝','博时','微众银行','场内']}
 ]);
 assert.deepEqual(investmentCategoryTypes('bond'),[{name:'国债',platforms:['支付宝']}]);
 assert.deepEqual(investmentCategoryTypes('gold'),[{name:'黄金',platforms:['中行']}]);
});
