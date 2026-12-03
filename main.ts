const f=require('fs'),p=require('path'),A=new Float64Array(8192),B=new Float64Array(8192),C=new Float64Array(8192),D=new Float64Array(72),E=new Float64Array(72),F=new Float64Array(72),G=new Uint8Array(72),H=new Uint16Array(72);let K;
function m(L,v){[u,t,z,Z,n,o,r]=L;w=z+1;k=u.length;e=k*w;D[0]=1;for(j=0,x=o;j<n;j++,x+=r){X=K[x];G[j]=X!=1;H[j+1]=H[j]+(X==0);D[j+1]=D[j]*(v?Math.exp(v[x]):1)}G[n]=1;for(k=0;k<u.length;k++){l=t[k];i=l+u[k];for(Y=0;Y<w;Y++){j=l+Y;Q=i+Y;C[k*w+Y]=G[Q]&&H[j]==H[Q]?D[Q]/D[j]:0}}for(k=0;k<=u.length;k++){b=k*w;l=k==u.length?Z:t[k];for(Y=0;Y<w;Y++){i=b+Y;M=k?A[i-w]*C[i-w]:+!Y;if(Y&&G[l+Y-1])M+=A[i-1];A[i]=M}}if(!A[e+z])return 0;E.fill(0,0,n);F.fill(0,0,n+1);for(k=u.length;k>=0;k--){b=k*w;l=k==u.length?Z:t[k];for(Y=z;Y>=0;Y--){i=b+Y;j=l+Y;M=+(i==e+z);if(Y<z&&G[j]){M=B[i+1];F[j]+=A[i]*M}if(k<u.length&&C[i]){S=B[i+w]*C[i];Q=A[i]*S;X=j+u[k];M+=S;F[X]+=Q;for(x=j;x<X;x++)E[x]+=Q}B[i]=M}}return 1}
function q(c,n,o,r){t=[];x=0;for(b of c){t.push(x);x+=b+1}return[c,t,n-(x?x-1:0),x,n,o,r]}
function s(W,H,cl){let N=W*H,L=cl.map((c,i)=>i<H?q(c,W,i*W,1):q(c,H,i-H,W));K=new Int8Array(N).fill(-1);let a=new Float64Array(N),b=new Float64Array(N),e=new Float64Array(N),c=0,t=[],d=[],u=new Uint8Array(L.length);
function B(n,p){for(let w=0;w<n;w++)for(let l=0;l<L.length;l++){let i=l<H?b:a,o=l<H?a:b,g=L[l];if(!m(g,i))return 0;c++;for(let j=0,x=g[5];j<g[4];j++,x+=g[6]){if(K[x]>=0)continue;let v=Math.log(E[j]/F[j])-i[x];o[x]+=p*((v>6?6:v<-6?-6:v)-o[x])}}for(let i=0;i<N;i++)e[i]=a[i]+b[i];return 1}
function Q(l){if(!u[l]){u[l]=1;d.push(l)}}
function A(x,v){K[x]=v;t.push(x);Q((x/W)|0);Q(H+x%W)}
function U(n){while(t.length>n)K[t.pop()]=-1}
function P(z){for(let h=0;h<d.length;h++){if(c>=z)return 0;c++;let l=d[h];u[l]=0,y=L[l];if(!m(y,null))return 0;for(let j=0,x=y[5];j<y[4];j++,x+=y[6])if(K[x]<0&&(!E[j]||!F[j])){K[x]=+(E[j]>0);t.push(x);Q(l<H?H+j:j)}}d.length=0;return 1}
function S(b){let z=c+b,o=t.length,k=[];for(let l=0;l<L.length;l++)Q(l);while(c<z){if(P(z)){let y=-1,i=-1;for(let x=0;x<N;x++)if(K[x]<0&&Math.abs(e[x])>i){i=Math.abs(e[x]);y=x}if(y<0){let g=Uint8Array.from(K);U(o);d.length=0;u.fill(0);return g}let v=+(e[y]>=0);k.push([y,t.length,v,0]);A(y,v)}else{if(c>=z)break;u.fill(0);d.length=0;while(k.length&&k[k.length-1][3])k.pop();if(!k.length)break;let g=k[k.length-1];U(g[1]);g[3]=1;A(g[0],1-g[2])}}u.fill(0);d.length=0;U(o);return null}
B(60,.45);let g=S(6e4);if(!g){B(30,.5);g=S(6e4)}return g}
function P(t){let L=t.trim().split(/\r?\n/),[W,H]=L[0].split(' ').map(Number);return[W,H,L.slice(1).map(x=>{x=x.trim();return x=='0'||!x?[]:x.split(/\s+/).map(Number)})]}
function O(g,W,H){let x='';for(let j=0;j<H;j++){for(let i=0;i<W;i++)x+=g[j*W+i]?'#':'.';x+='\n'}return x}
let z=process.argv[2];
if(z){let[W,H,c]=P(f.readFileSync(z,'utf8'));process.stdout.write(O(s(W,H,c)||new Uint8Array(W*H),W,H))}
else{let I=process.env.MAKEFUN_INPUT_DIR||'/input',Y=process.env.MAKEFUN_OUTPUT_DIR||'/output';for(let d of f.readdirSync(I).sort()){let[W,H,c]=P(f.readFileSync(p.join(I,d,'puzzle.txt'),'utf8')),g=s(W,H,c),y=p.join(Y,d);f.mkdirSync(y,{recursive:true});f.writeFileSync(p.join(y,'solution.txt'),O(g||new Uint8Array(W*H),W,H))}}
