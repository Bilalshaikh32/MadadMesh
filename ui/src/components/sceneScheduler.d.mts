export function createFrameScheduler(options:{
 request:(callback:FrameRequestCallback)=>number;
 cancel:(id:number)=>void;
 draw:(time:number)=>void;
 isVisible:()=>boolean;
 isContinuous:()=>boolean;
}):{invalidate:()=>void;visibilityChanged:()=>void;dispose:()=>void};
