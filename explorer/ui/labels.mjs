const gap = 12
const dotRadius = 7 // Round up the 13px marker to cover fractional positions.
const offset = dotRadius + gap

// Lay labels out away from the centre of the cluster. Keep a previously
// successful direction during an orbit to avoid flicker.
const directions = [[1,-1],[-1,-1],[1,1],[-1,1],[0,-1],[0,1],[1,0],[-1,0]]

export function layoutPins(points, width, height, obstacles = []) {
  const result = Array(points.length).fill(null)
  const occupied = [...obstacles]
  const order = []
  for (let i = 0; i < points.length; i++) {
    const {x, y} = points[i]
    if (!(x >= 0 && x <= width && y >= 0 && y <= height)) continue
    // Reserve every visible dot before placing any labels, including dots
    // whose own labels can't fit.
    occupied.push({left:x-dotRadius, right:x+dotRadius, top:y-dotRadius, bottom:y+dotRadius})
    order.push(i)
  }
  if (!order.length) return result
  const meanX = order.reduce((sum,i)=>sum+points[i].x,0)/order.length
  const meanY = order.reduce((sum,i)=>sum+points[i].y,0)/order.length
  order.sort((a,b) => points[b].priority - points[a].priority || a-b)
  const fits = (left,top,right,bottom) => (
    left >= gap && top >= gap && right <= width-gap && bottom <= height-gap &&
    !occupied.some(box =>
      left < box.right+gap && right > box.left-gap &&
      top < box.bottom+gap && bottom > box.top-gap
    )
  )

  for (const i of order) {
    const {x, y, width:w, height:h} = points[i]
    if (!(w > 0 && h > 0)) continue
    // Keep the side used on the previous frame until it would overlap.
    // This stops labels from flicking between corners while the view moves.
    const preferred = points[i].side
    const radial = directions.find(([dx,dy])=>dx===(x<meanX?-1:1)&&dy===(y>meanY?1:-1))
    const first = directions.includes(preferred) ? preferred : radial
    const options = [first,...directions.filter(v=>v!==first).sort((a,b)=>radial[0]*(b[0]-a[0]))]
    for (const side of options) {
      const [dx, dy] = side
      let left = dx===0 ? x-w/2 : dx>0 ? x+offset : x-offset-w
      let top = dy===0 ? y-h/2 : dy>0 ? y+offset : y-offset-h
      if (order.length>1) {
        left = Math.max(gap,Math.min(width-gap-w,left))
        top = Math.max(gap,Math.min(height-gap-h,top))
      }
      const right = left+w, bottom = top+h
      if (!fits(left,top,right,bottom)) continue
      occupied.push({left, top, right, bottom})
      result[i] = {left, top, side}
      break
    }
    // A narrow screen can rule out all eight positions even with plenty
    // of free space. Slide along the nearest free edge within stem reach.
    if(result[i] || w>width-2*gap || h>height-2*gap || order.length>12)continue
    const columns=[gap,width-gap-w,x-w/2],rows=[gap,height-gap-h,y-h/2]
    for(const box of occupied){
      columns.push(box.left-gap-w,box.right+gap)
      rows.push(box.top-gap-h,box.bottom+gap)
    }
    let best=Infinity
    for(const left of columns)for(const top of rows){
      const right=left+w,bottom=top+h
      if(!fits(left,top,right,bottom))continue
      const distance=Math.hypot(Math.max(0,left-x,x-right),Math.max(0,top-y,y-bottom))
      if(distance>86)continue
      const score=distance+.25*Math.hypot(x-left-w/2,y-top-h/2)
      if(score<best){best=score;result[i]={left,top,side:preferred}}
    }
    if(result[i]){
      const {left,top}=result[i]
      occupied.push({left,top,right:left+w,bottom:top+h})
    }
  }
  return result
}
