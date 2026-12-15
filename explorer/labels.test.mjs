import assert from 'node:assert/strict'
import test from 'node:test'
import { layoutPins } from './ui/labels.mjs'

const pin = (x,y,width=122,height=60,priority=0) => ({x,y,width,height,priority})

// Check actual rectangles rather than depending on the placement order.
function checkLayout(points, width, height) {
  const labels = layoutPins(points,width,height)
  assert.equal(labels.length,points.length)
  const occupied = []
  for (const {x,y} of points) {
    if (x >= 0 && x <= width && y >= 0 && y <= height) {
      occupied.push({left:x-6.5, right:x+6.5, top:y-6.5, bottom:y+6.5})
    }
  }
  labels.forEach((label,i) => {
    if (!label) return
    const {left,top} = label
    const right = left+points[i].width, bottom = top+points[i].height
    assert.ok(left >= 0 && top >= 0 && right <= width && bottom <= height)
    for (const box of occupied) {
      const distance = Math.max(left-box.right,box.left-right,top-box.bottom,box.top-bottom)
      assert.ok(distance >= 12-1e-9, 'clearance for pin '+i+' was '+distance)
    }
    occupied.push({left,right,top,bottom})
  })
  return labels
}

test('Almaty and Kolkata both fit the 860 by 792 globe without touching either pin', () => {
  const pins = [pin(475,289,137,63),pin(530,367,141,63,1)]
  for (const order of [pins,[...pins].reverse()]) {
    assert.ok(checkLayout(order,860,792).every(Boolean))
  }
})

test('all eight positions work when the viewport rules out the other seven', () => {
  for (const x of [0,80,160]) for (const y of [0,55,110]) {
    if (x === 80 && y === 55) continue
    const [label] = checkLayout([pin(x,y,112,56)],160,110)
    assert.ok(label)
    assert.equal(Math.sign(label.left+56-x),Math.sign(80-x))
    assert.equal(Math.sign(label.top+28-y),Math.sign(55-y))
  }
})

test('higher priority wins scarce space, ties keep input order, and inputs stay untouched', () => {
  const low = Object.freeze(pin(75,105,112,56,1))
  const high = Object.freeze(pin(85,105,112,56,2))
  const points = Object.freeze([low,high])
  const [a,b] = checkLayout(points,160,110)
  assert.equal(a,null)
  assert.ok(b)
  assert.deepEqual(checkLayout([high,low],160,110),[b,null])
  const tied = checkLayout([low,low],160,110)
  assert.ok(tied[0])
  assert.equal(tied[1],null)
})

test('a dot still blocks labels when its own label cannot fit', () => {
  const anchor = pin(200,180,102,52,2)
  const [preferred] = checkLayout([anchor],440,320)
  const blocker = pin(preferred.left+10,preferred.top+20,800,500)
  const [moved,hidden] = checkLayout([anchor,blocker],440,320)
  assert.ok(moved)
  assert.notDeepEqual(moved,preferred)
  assert.equal(hidden,null)
})

test('offscreen points and empty labels are skipped, and dense fractional positions stay safe', () => {
  assert.deepEqual(layoutPins([],390,310),[])
  assert.deepEqual(layoutPins([pin(-1,100),pin(391,100),pin(70,100,0),pin(100,311)],390,310),[null,null,null,null])
  const pins = Array.from({length:48},(_,i) => pin(65.7+i*47%240,65.2+i*73%165,80.4+i%15,45.1+i%3,i%4))
  const results = checkLayout(pins,390,310)
  assert.ok(results.some(Boolean))
  assert.ok(results.includes(null))
  assert.deepEqual(layoutPins(pins,390,310),results)
})

test('labels avoid the zoom tools and search overlay',()=>{
 const pt={x:80,y:130,width:92,height:46,priority:2}
 const obstacle={left:95,top:45,right:205,bottom:114}
 const [label]=layoutPins([pt],320,310,[obstacle])
 assert.ok(label.top>obstacle.bottom+12)
})

test('an orbit keeps label placement stable until a real obstacle forces another side',()=>{
 const a=pin(195,112,94,46)
 const [first]=layoutPins([a],400,310,[{left:210,right:340,top:30,bottom:105}])
 const b={...a,x:193,side:first.side}
 const [next]=layoutPins([b],400,310)
 assert.deepEqual(first.side,next.side)
 const [moved]=layoutPins([b],400,310,[{left:next.left,right:next.left+94,top:next.top,bottom:next.top+46}])
 assert.ok(moved)
 assert.notDeepEqual(next.side,moved.side)
})

test('Dubai, Goa, Galle and Phu Quoc all retain their labels on a narrow map',()=>{
 const pins=[pin(111,138,134,59,1),pin(170,181,92,46),pin(193,217,97,46),pin(280,195,113,46)]
 const obstacles=[{left:85,right:305,top:2,bottom:37},{left:87,right:303,top:313,bottom:340},{left:339,right:378,top:148,bottom:330}]
 const labels=layoutPins(pins,390,340,obstacles)
 assert.ok(labels.every(Boolean))
 const boxes=[...obstacles]
 labels.forEach(({left,top},i)=>{
  const right=left+pins[i].width,bottom=top+pins[i].height
  for(const box of boxes)assert.ok(Math.max(box.left-right,left-box.right,box.top-bottom,top-box.bottom)>=12)
  boxes.push({left,top,right,bottom})
 })
})
