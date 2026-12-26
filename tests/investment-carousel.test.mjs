import test from 'node:test';
import assert from 'node:assert/strict';
import {swipePage} from '../finance/investment-carousel.mjs';

test('category swipe uses half the card width, not velocity or absolute pixels',()=>{
 for(const width of [240,300,390,600]){
  assert.equal(swipePage(1,-width/2+1,width,4),1);
  assert.equal(swipePage(1,-width/2,width,4),2);
  assert.equal(swipePage(1,width/2-1,width,4),1);
  assert.equal(swipePage(1,width/2,width,4),0);
 }
});
test('category swipe advances one card and has no wraparound or half-page state',()=>{
 assert.equal(swipePage(0,400,300,4),0);
 assert.equal(swipePage(3,-400,300,4),3);
 assert.equal(swipePage(0,-1500,300,4),1);
 assert.equal(swipePage(3,1500,300,4),2);
});
