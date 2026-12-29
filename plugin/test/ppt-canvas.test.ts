import test from "node:test";
import assert from "node:assert/strict";
import {
	moveOffset, drawnFrame, rotatedResize, contained, connectionSites, lineEndpoints, lineFrame,
	nudgeStep, pictureHeight, mappedAnchor,
} from "../src/office/edit/dragMath";
import { resizeBoundary, scaledSizes } from "../src/office/ooxml/table";

const box = {x: 10, y: 20, w: 100, h: 50, rot: 0, flipH: false, flipV: false};

test("Shift locks even a near guide and Alt suppresses both guides", () => {
	const guides = {xs: [41], ys: [22]};
	const aligned = moveOffset(box, 30, 1, guides, 6, true);
	assert.deepEqual([aligned.dx, aligned.dy, aligned.ys.length], [31, 0, 0]);
	const free = moveOffset(box, 30, 1, guides, 0, false);
	assert.deepEqual([free.dx, free.dy], [30, 1]);
	assert.equal(moveOffset(box, 0, 0, guides, 6, false).dy, 0);
});
test("Shift draws a square backwards and quantizes a line to 45 degrees", () => {
	const a = {x: 100, y: 80}, b = {x: 60, y: 50};
	assert.deepEqual(drawnFrame(a,b,true,false), {x:60,y:40,w:40,h:40});
	const line = drawnFrame(a,b,true,true);
	assert.equal(line.w, line.h);
	assert.equal(drawnFrame(a,{x:60,y:78},true,true).h, 0);
});
test("table edges conserve adjacent columns, grow the last and resize rows independently", () => {
	assert.deepEqual(resizeBoundary([120,80,30],0,40,true),[160,40,30]);
	assert.deepEqual(resizeBoundary([120,80,30],1,80,true),[120,104,6]);
	assert.deepEqual(resizeBoundary([120,80,30],2,10,true),[120,80,40]);
	assert.deepEqual(resizeBoundary([120,80,30],0,-500,false),[6,80,30]);
	assert.deepEqual(scaledSizes([10,10,10],100),[33,34,33]);
	assert.equal(scaledSizes([11,17,13,57],325101).reduce((a,b)=>a+b),325101);
});
test("Ctrl+corner preserves center and ratio even at minimum size", () => {
	for (const rot of [0, 30, 90]) {
		const f = rotatedResize({...box,rot},{fx:1,fy:1},-150,-100,true,true);
		assert.equal(f.w / f.h, 2);
		assert.equal(f.x + f.w/2, 60);
		assert.equal(f.y + f.h/2, 45);
	}
});
test("arrow steps are 2 mm and one slide pixel", () => {
	assert.equal(Math.round(nudgeStep(false) * 9525),72000);
	assert.equal(nudgeStep(true),1);
});
test("picture replacement retains crop fractions when computing visible height", () => {
	assert.equal(pictureHeight(200,400,300,null),150);
	assert.equal(pictureHeight(200,400,300,{l:0.25,r:0.25,t:0,b:0}),300);
});
test("marquee needs all rotated corners, inclusive of the boundary", () => {
	assert.equal(contained(box,box),true);
	assert.equal(contained(box,{...box,x:11}),false);
	assert.equal(contained({...box,rot:45},box),false);
});
test("OOXML connection indices and endpoint direction survive flips and rotation", () => {
	assert.deepEqual(connectionSites(box),[{x:60,y:20},{x:10,y:45},{x:60,y:70},{x:110,y:45}]);
	assert.equal(connectionSites({...box,flipH:true})[1].x,110);
	for (const rot of [0,30,90]) for (const flipH of [false,true]) {
		const [a,b] = lineEndpoints({...box,rot,flipH});
		const result = lineEndpoints(lineFrame(a,b,rot));
		assert.ok(Math.hypot(result[0].x-a.x,result[0].y-a.y)<1e-8);
		assert.ok(Math.hypot(result[1].x-b.x,result[1].y-b.y)<1e-8);
	}
});

test("a custom connector site follows a resize and translation", () => {
	assert.deepEqual(mappedAnchor({x:35,y:30},box,{...box,x:110,y:0,w:200,h:150}),{x:160,y:30});
});
