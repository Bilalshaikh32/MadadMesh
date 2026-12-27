// Shared domain geography; estimates between known zones, not road routing.
export const ZONES=['Lyari','Saddar','Gulshan','Korangi','North Nazimabad','Orangi'];
const coords={'Lyari':[24.86,67.01],Saddar:[24.86,67.03],Gulshan:[24.92,67.09],Korangi:[24.83,67.14],'North Nazimabad':[24.94,67.04],Orangi:[24.95,66.99]};
export const distance=(a,b)=>{const p=coords[a],q=coords[b];return p&&q?Math.hypot((p[0]-q[0])*111,(p[1]-q[1])*101):999;};
