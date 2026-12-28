import test from 'node:test';
import assert from 'node:assert/strict';
import {currencyCardIndex,currencyCarouselEnabled,CURRENCY_CAROUSEL_MEDIA} from '../finance/statistics-ui.mjs';
import {swipePage} from '../finance/investment-carousel.mjs';

test('currency selection follows currency identity when history or filters alter the set',()=>{
 assert.equal(currencyCardIndex(['CNY','EUR','USD'],'USD',1),2);
 assert.equal(currencyCardIndex(['CNY','JPY','USD'],'JPY',0),1);
 assert.equal(currencyCardIndex(['CNY'],'USD',3),0);
 assert.equal(currencyCardIndex([], 'JPY', 1),0);
});
test('currency gestures retain the investment card deliberate swipe and per-list bounds',()=>{
 for(const width of [250,320,390,600]){
  assert.equal(swipePage(1,-5,width,3),1);
  assert.equal(swipePage(1,-30,width,3),2);
  assert.equal(swipePage(1,30,width,3),0);
  assert.equal(swipePage(0,30,width,3),0);
  assert.equal(swipePage(2,-30,width,3),2);
  assert.equal(swipePage(1,-20,width,3,-50),1);
 }
});


test('layout switch follows the narrow viewport breakpoint, not central panel width',()=>{
 assert.equal(CURRENCY_CAROUSEL_MEDIA,'(max-width:760px)');
 assert.equal(currencyCarouselEnabled(false,3),false); // 1363px desktop: even a 964px panel is grid-only
 assert.equal(currencyCarouselEnabled(true,3),true);
 assert.equal(currencyCarouselEnabled(true,1),false);
 assert.equal(currencyCarouselEnabled(true,0),false);
});
