import test from 'node:test';
import assert from 'node:assert/strict';
import {journeyMarkup,normalizeJourney,assetGeometry} from '../annual/journey.mjs';
test('journey displays only typed, in-year supplied records and escapes text',()=>{
 const input={moments:[{date:'2026-04-04',title:'<script>bad</script>',detail:'<img onerror=bad>'},{date:'2027-01-01',title:'wrong year'},{date:'2026-02-29',title:'invalid'},{date:'2026-12',title:'month precision'}],mountains:[{date:'2026-03',name:'山峰',dateLabel:'春天'}],assetPoints:[{date:'2026-01-01',amount:0},{date:'2026-12',amount:99},{date:'2026-12-31',amount:500},{date:'2025-12-31',amount:900}]};
 const n=normalizeJourney(input,2026);assert.equal(n.moments.length,2);assert.equal(n.mountains[0].dateLabel,'春天');assert.equal(n.assetPoints.length,2);
 const html=journeyMarkup(input,2026);assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/<script>|wrong year|invalid/);assert.match(html,/山峰/);assert.match(html,/500/);
 assert.equal(journeyMarkup({},2026),'');
});
test('asset chart proportions use actual dates and finite values, one-point and flat series are safe',()=>{
 const a=normalizeJourney({assetPoints:[{date:'2026-12-31',amount:20},{date:'2026-01-01',amount:20},{date:'2026-01-02',amount:-4}]},2026);
 const g=assetGeometry(a.assetPoints);assert.equal(g.net,0);assert.ok(g.coords[1].x<65);assert.ok(g.coords.every(x=>Number.isFinite(x.x)&&Number.isFinite(x.y)));
 assert.equal(assetGeometry([{date:'2026-02-01',amount:1}]).coords[0].y,117);
 assert.equal(assetGeometry([]),null);
});
