// Draw one frame per explicit invalidation; animate only while actually visible.
// Inject browser primitives so scheduling/lifecycle logic can be tested deterministically.
export function createFrameScheduler({request,cancel,draw,isVisible,isContinuous}){
 let pending=null,disposed=false;
 function invalidate(){
  if(disposed||!isVisible()||pending!==null)return;
  pending=request(timestamp=>{
   pending=null;
   if(disposed||!isVisible())return;
   draw(timestamp);
   if(isContinuous())invalidate();
  });
 }
 function visibilityChanged(){
  if(!isVisible()){
   if(pending!==null)cancel(pending);
   pending=null;
  }else invalidate();
 }
 function dispose(){disposed=true;if(pending!==null)cancel(pending);pending=null;}
 return {invalidate,visibilityChanged,dispose};
}
