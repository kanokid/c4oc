import{A as e,D as t,G as n,I as r,J as i,K as a,N as o,R as s,T as c,V as l,W as u,X as d,Y as f,b as p,d as m,et as h,i as g,j as _,k as v,n as y,q as b,r as x,s as S,u as C,v as w,y as T}from"./CIMc7bqm.js";import{a as E,n as D,t as O}from"./BlT9BQqK.js";var k=e=>e===1?2:1,A=(e,t)=>e*7+t;function j(){return Array(42).fill(0)}function M(e,t){if(!Number.isInteger(t)||t<0||t>=7)return-1;for(let n=5;n>=0;n--)if(e[A(n,t)]===0)return n;return-1}function N(e,t,n){let r=M(e,t);if(r<0)return null;let i=e.slice();return i[A(r,t)]=n,{board:i,row:r,col:t}}var P=[[0,1],[1,0],[1,1],[1,-1]];function F(e,t,n){let r=e[A(t,n)];if(r===0)return null;let i=new Set;for(let[a,o]of P){let s=[A(t,n)];for(let i of[1,-1]){let c=t+a*i,l=n+o*i;for(;c>=0&&c<6&&l>=0&&l<7&&e[A(c,l)]===r;)s.push(A(c,l)),c+=a*i,l+=o*i}s.length>=4&&s.forEach(e=>i.add(e))}return i.size>0?[...i].sort((e,t)=>e-t):null}var I=e=>e.every(e=>e!==0);function L(e,t,n){let r=F(e,t,n);return r?{kind:`win`,winner:e[A(t,n)],cells:r}:I(e)?{kind:`draw`}:{kind:`playing`}}var R=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5],z=`#version 300 es
in vec2 corner;
void main() { gl_Position = vec4(corner, 0.0, 1.0); }`,B=`#version 300 es
precision highp float;

uniform vec2 uSize;        // canvas, in cells
uniform vec2 uOrigin;      // board's top-left, in cells
uniform float uC;          // one column's width, in cells
uniform float uCells[42]; // piece (0 none, 1 red, 2 yellow) + 4 if it is part of the win
uniform vec3 uFall;        // the falling piece: x, y, player (0: none)
uniform vec3 uHover;       // the piece waiting above the board: x, y, player (0: none)
uniform vec3 uGhost;       // where the waiting piece would land: col, row, player (0: none)
uniform float uGlow;       // the winning pieces' pulse, 0-1
uniform float uDim;        // how far the rest has dimmed, 0-1
uniform float uWave;       // the shockwave's distance out from the board, in cells
uniform float uWaveLight;  // and its strength
uniform vec4 uTheme;       // page light, its fall top to bottom, shadow, edge strength
uniform float uWaveSign;
uniform vec3 uRamps[32];   // page, blue, red, yellow: eight steps each
uniform float uSymbols;    // 1: shapes on the pieces (a cross on red, a triangle on yellow)

out vec4 outColour;

const float BAYER[16] = float[16](${R.map(e=>((e+.5)/16).toFixed(5)).join(`,`)});
// Toward the light, on screen (y down): up and to the left.
const vec2 LIGHT = vec2(-0.55, -0.83);

float R, RP, E;

bool boardAt(vec2 p) {
	vec2 lp = p - uOrigin;
	if (lp.x < 0.0 || lp.y < 0.0 || lp.x >= 7.0 * uC || lp.y >= 6.0 * uC) return false;
	vec2 d = lp - floor(lp / uC) * uC - 0.5 * uC;
	return length(d) > R;
}

float pageLight(vec2 p) {
	return uTheme.x + uTheme.y * (p.y / uSize.y);
}

// A ridged checker: a raised rim, a soft fold, a recessed face.
float ridgeLight(vec2 d) {
	float e = length(d);
	float lit = dot(d, LIGHT);
	float f = e > 0.0 ? lit / e : 0.0;
	float fall = 0.92 + 0.14 * (lit / RP);
	float ri = RP * 0.58;
	float v = e > ri ? 0.64 * fall : 0.56 * fall;
	v = mix(v, f > 0.0 ? 0.5 : 0.74, uTheme.w * (1.0 - smoothstep(0.0, 1.4 * uC / 14.0, abs(e - ri))) * abs(f) * 0.8);
	return mix(v, f > 0.0 ? 0.76 : 0.42, uTheme.w * smoothstep(RP - E, RP, e) * (0.4 + 0.6 * abs(f)));
}

// The colourblind shapes: a cross for red, a triangle (point up) for
// yellow. q is in units of the face's radius.
bool symbolAt(vec2 q, float player) {
	if (player < 1.5) {
		vec2 a = abs(q);
		return max(a.x, a.y) < 0.62 && abs(a.x - a.y) < 0.3;
	}
	return q.y < 0.5 && q.y > -0.72 && abs(q.x) < (q.y + 0.72) * 0.62;
}

// A piece's light: the ridged checker, and the player's shape pressed into
// its face if asked for. Pressed in, so lit from the upper left its upper
// left wall is in shadow and its lower right wall catches the light.
float pieceLight(vec2 d, float player) {
	float ridge = ridgeLight(d);
	if (uSymbols < 0.5) return ridge;
	// Sized to the piece, not its inner face, so the shape reads at a glance.
	float rs = RP * 0.86;
	if (!symbolAt(d / rs, player)) return ridge;
	if (!symbolAt((d + vec2(1.0)) / rs, player)) return 0.12;
	if (!symbolAt((d - vec2(1.0)) / rs, player)) return 0.66;
	return 0.26;
}

bool inDisc(vec2 p, vec3 piece) {
	if (piece.z < 0.5) return false;
	vec2 d = p - piece.xy;
	return dot(d, d) <= RP * RP;
}

void main() {
	R = 5.5 * uC / 14.0;
	RP = R - 0.6 * uC / 14.0;
	E = 1.8 * uC / 14.0;
	float CB = 3.0 * uC / 14.0;
	float CP = 2.0 * uC / 14.0;

	vec2 p = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
	ivec2 at = ivec2(mod(floor(p), 4.0));
	float th = BAYER[at.y * 4 + at.x];

	float light;
	int ink = 0;
	vec2 lp = p - uOrigin;
	bool inF = inDisc(p, uFall);
	bool inH = inDisc(p, uHover);

	if (lp.x >= 0.0 && lp.y >= 0.0 && lp.x < 7.0 * uC && lp.y < 6.0 * uC) {
		vec2 cell = floor(lp / uC);
		vec2 d = lp - cell * uC - 0.5 * uC;
		float dd = length(d);
		if (dd > R) {
			// The board's face: blue plastic under the fall of light, each
			// hole's lip and the board's own edges picked out.
			ink = 1;
			light = 0.6 * (0.94 + 0.1 * dot(lp - vec2(3.5, 3.0) * uC, LIGHT) / (3.5 * uC));
			float f = dot(d, LIGHT) / dd;
			light = mix(light, f > 0.0 ? 0.46 : 0.74, uTheme.w * (1.0 - smoothstep(R, R + E, dd)) * (0.4 + 0.6 * abs(f)));
			float te = min(lp.x, lp.y);
			float be = min(7.0 * uC - lp.x, 6.0 * uC - lp.y);
			if (te < E) light = mix(light, 0.76, uTheme.w * (1.0 - smoothstep(0.0, E, te)));
			else if (be < E) light = mix(light, 0.44, uTheme.w * (1.0 - smoothstep(0.0, E, be)));
		} else {
			// A hole: whatever sits in it, in the board's shade.
			float v = uCells[int(cell.y) * 7 + int(cell.x)];
			float piece = mod(v, 4.0);
			bool won = v >= 4.0;
			float sh = boardAt(p - CP) ? uTheme.z : 1.0;
			bool ghostHere = uGhost.z > 0.5 && abs(cell.x - uGhost.x) < 0.5 && abs(cell.y - uGhost.y) < 0.5;
			if (piece > 0.5 && dd <= RP) {
				ink = int(piece) + 1;
				light = pieceLight(d, piece);
				if (won) light += uGlow * 0.18;
				else light = mix(light, 0.5, uDim * 0.35);
				light *= sh;
			} else if (inF) {
				ink = int(uFall.z) + 1;
				light = pieceLight(p - uFall.xy, uFall.z) * sh;
			} else if (ghostHere && dd <= RP && ((int(p.x) + int(p.y)) & 1) == 0) {
				// The landing preview: the piece printed at half coverage.
				ink = int(uGhost.z) + 1;
				light = pieceLight(d, uGhost.z) * 0.92 * sh;
			} else {
				light = pageLight(p) * (boardAt(p - CB) ? uTheme.z : 1.0);
			}
		}
	} else if (inF) {
		ink = int(uFall.z) + 1;
		light = pieceLight(p - uFall.xy, uFall.z);
	} else if (inH) {
		ink = int(uHover.z) + 1;
		light = pieceLight(p - uHover.xy, uHover.z);
	} else {
		// The page, and the shadows cast on it.
		light = pageLight(p);
		if (boardAt(p - CB) || inDisc(p - CB, uFall) || inDisc(p - CB, uHover)) light *= uTheme.z;
		if (uWaveLight > 0.0) {
			vec2 o = max(max(-lp, vec2(0.0)), lp - vec2(7.0, 6.0) * uC);
			float z = (length(o) - uWave) / (8.0 * uC / 14.0);
			light += uWaveSign * uWaveLight * exp(-z * z);
		}
	}

	float v = clamp(light, 0.0, 1.0) * 7.0;
	int level = min(7, int(floor(v)) + (fract(v) > th ? 1 : 0));
	outColour = vec4(uRamps[ink * 8 + level], 1.0);
}`;function V(e,t,n){let r=e.createShader(t);if(!r)throw Error(`Could not make a shader.`);if(e.shaderSource(r,n),e.compileShader(r),!e.getShaderParameter(r,e.COMPILE_STATUS))throw Error(e.getShaderInfoLog(r)??`The board shader did not compile.`);return r}function ee(e){let t=e.getContext(`webgl2`,{antialias:!1,premultipliedAlpha:!1});if(!t)throw Error(`No WebGL 2 here.`);let n=t.createProgram();if(t.attachShader(n,V(t,t.VERTEX_SHADER,z)),t.attachShader(n,V(t,t.FRAGMENT_SHADER,B)),t.linkProgram(n),!t.getProgramParameter(n,t.LINK_STATUS))throw Error(t.getProgramInfoLog(n)??`The board shader did not link.`);t.useProgram(n);let r=t.createBuffer();t.bindBuffer(t.ARRAY_BUFFER,r),t.bufferData(t.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),t.STATIC_DRAW);let i=t.getAttribLocation(n,`corner`);t.enableVertexAttribArray(i),t.vertexAttribPointer(i,2,t.FLOAT,!1,0,0);let a=e=>t.getUniformLocation(n,e),o={size:a(`uSize`),origin:a(`uOrigin`),c:a(`uC`),cells:a(`uCells`),fall:a(`uFall`),hover:a(`uHover`),ghost:a(`uGhost`),glow:a(`uGlow`),dim:a(`uDim`),wave:a(`uWave`),waveLight:a(`uWaveLight`),theme:a(`uTheme`),waveSign:a(`uWaveSign`),ramps:a(`uRamps`),symbols:a(`uSymbols`)},s=e=>e?[e.x,e.y,e.player]:[0,0,0];return{setTheme(e){t.uniform4f(o.theme,e.pageLight,e.pageFall,e.shadow,e.edge),t.uniform1f(o.waveSign,e.waveSign),t.uniform3fv(o.ramps,new Float32Array(E(e).flat()))},draw(n,r){(e.width!==n.width||e.height!==n.height)&&(e.width=n.width,e.height=n.height),t.viewport(0,0,n.width,n.height),t.uniform2f(o.size,n.width,n.height),t.uniform2f(o.origin,n.x,n.y),t.uniform1f(o.c,n.c),t.uniform1fv(o.cells,r.cells),t.uniform3f(o.fall,...s(r.fall)),t.uniform3f(o.hover,...s(r.hover)),t.uniform3f(o.ghost,...r.ghost?[r.ghost.col,r.ghost.row,r.ghost.player]:[0,0,0]),t.uniform1f(o.glow,r.glow),t.uniform1f(o.dim,r.dim),t.uniform1f(o.wave,r.wave),t.uniform1f(o.waveLight,r.waveLight),t.uniform1f(o.symbols,+!!r.symbols),t.drawArrays(t.TRIANGLE_STRIP,0,4)},destroy(){t.deleteBuffer(r),t.deleteProgram(n),t.getExtension(`WEBGL_lose_context`)?.loseContext()}}}var te=t(`<p class="failed svelte-jpc25w">This browser can't draw the board (it needs WebGL 2).</p>`),ne=t(`<div class="board fade-in svelte-jpc25w" role="application" aria-label="Connect 4 board. Left and right arrows choose a column, Enter drops a piece, or press 1 to 7." tabindex="0"><canvas></canvas> <!></div>`);function H(t,p){d(p,!0);let v=y(p,`win`,3,null),S=y(p,`interactive`,3,!0),E=y(p,`top`,3,72),k=y(p,`bottom`,3,64),A=b(0),j=b(0),N,P=b(!1),F=i(()=>Math.max(1,Math.ceil(s(A)/2))),I=i(()=>Math.max(1,Math.ceil(s(j)/2))),L=i(()=>{let e=Math.ceil(E()/2),t=Math.ceil(k()/2),n=s(I)>s(F)*1.3,r=n?7.15:7.3,i=Math.max(14,Math.min(40,Math.floor(Math.min((s(F)-8)/r,(s(I)-e-t)/7.8)))),a=s(I)-e-t-7.8*i;return{width:s(F),height:s(I),x:Math.floor((s(F)-7*i)/2),y:Math.round(e+1.8*i+Math.max(0,a*(n?.8:.5))),c:i}}),R=b(null),z=null,B=[],V=null,H=0,U=typeof matchMedia<`u`&&matchMedia(`(prefers-reduced-motion: reduce)`).matches,W=e=>s(L).x+(e+.5)*s(L).c,G=e=>s(L).y+(e+.5)*s(L).c,K=()=>s(L).y-1.2*s(L).c;n(()=>{let e=p.board;l(()=>re(e))});function re(e){let t=[],n=!1;for(let r=0;r<e.length;r++)(B[r]??0)===0&&e[r]!==0?t.push(r):(B[r]??0)!==0&&e[r]!==(B[r]??0)&&(n=!0);if(t.length!==0||n||B.length!==e.length){if(t.length===1&&!n&&B.length===e.length){let n=t[0],r=n%7;z={index:n,col:r,row:Math.floor(n/7),player:e[n],y:K(),vy:0},H=W(r)}else z=null}v()||(V=null),B=e.slice()}function q(e){!S()||z||v()||M(p.board,e)<0||p.ondrop?.(e)}function J(e){let t=e.offsetX/2;return Math.max(0,Math.min(6,Math.floor((t-s(L).x)/s(L).c)))}function ie(e){a(R,J(e),!0)}function Y(e){e.pointerType===`mouse`&&a(R,null)}function ae(e){if(e.button!==0)return;let t=J(e);a(R,t,!0),q(t),e.pointerType!==`mouse`&&a(R,null)}function oe(e){let t=s(R)??3;if(e.key===`ArrowLeft`)a(R,Math.max(0,t-1),!0);else if(e.key===`ArrowRight`)a(R,Math.min(6,t+1),!0);else if(e.key===`Enter`||e.key===` `||e.key===`ArrowDown`)q(t);else if(/^[1-7]$/.test(e.key))a(R,Number(e.key)-1),q(s(R));else return;e.preventDefault()}T(()=>{let e;try{e=ee(N)}catch(e){console.error(e),a(P,!0);return}let t=``,n=performance.now(),r=0,i=new Float32Array(42),o=a=>{let c=Math.min(1/30,(a-n)/1e3);n=a;let l=s(L),u=l.c/14;if(O.name!==t&&(t=O.name,e.setTheme(O.current)),z){let e=90*l.c,t=G(z.row);z.vy+=e*c,z.y+=z.vy*c,z.y>=t&&(z.y=t,!U&&z.vy>1.5*l.c?z.vy=-z.vy*.15:(z=null,p.onlanded?.()))}v()&&!z&&V===null&&(V=a);let d=V===null?-1:(a-V)/1e3;for(let e=0;e<i.length;e++)i[e]=z&&z.index===e?0:B[e]??0;if(d>=0&&v())for(let e of v())i[e]+=4;let f=S()&&!z&&!v()&&s(R)!==null;if(s(R)!==null){let e=W(s(R));H+=(e-H)*(1-Math.exp(-c*22)),Math.abs(e-H)<.25&&(H=e)}let m=U?0:Math.round(Math.sin(a/320)*u),h=f&&s(R)!==null?M(p.board,s(R)):-1;e.draw(l,{cells:i,fall:z?{x:W(z.col),y:Math.round(z.y),player:z.player}:null,hover:f?{x:Math.round(H),y:Math.round(K())+m,player:p.turn}:null,ghost:h>=0&&s(R)!==null?{col:s(R),row:h,player:p.turn}:null,glow:d<0?0:U?.6:.5+.5*Math.sin(d*6),dim:d<0?0:Math.min(1,d/.4),wave:d<0?0:d*60*u,waveLight:d<0||U?0:Math.max(0,1-d)*.3,symbols:D.symbols}),r=requestAnimationFrame(o)};return r=requestAnimationFrame(o),()=>{cancelAnimationFrame(r),e.destroy()}});var X=ne(),Z=o(X);let Q,$;x(Z,e=>N=e,()=>N);var se=r(Z,2),ce=e=>{var t=te();c(e,t)};w(se,e=>{s(P)&&e(ce)}),h(X),u(()=>{Q=m(Z,1,`svelte-jpc25w`,null,Q,{clickable:S()&&!v()}),$=C(Z,``,$,{width:`${s(F)*2}px`,height:`${s(I)*2}px`})}),e(`keydown`,X,oe),e(`pointermove`,Z,ie),_(`pointerleave`,Z,Y),e(`pointerup`,Z,ae),g(X,`clientWidth`,e=>a(A,e)),g(X,`clientHeight`,e=>a(j,e)),c(t,X),f()}v([`keydown`,`pointermove`,`pointerup`]);var U=t(`<div class="center svelte-1elxaub"><!></div>`),W=t(`<header class="svelte-1elxaub"><a class="wordmark svelte-1elxaub" href="/" aria-label="c4oc, home"><span aria-hidden="true"><span class="r svelte-1elxaub">c</span><span class="y svelte-1elxaub">4</span><span class="r svelte-1elxaub">o</span><span class="y svelte-1elxaub">c</span></span></a> <!> <div class="tools svelte-1elxaub"><button class="btn icon symbols svelte-1elxaub" aria-label="Shapes on pieces (colourblind mode)" title="Shapes on pieces"><svg viewBox="0 0 16 16" aria-hidden="true" class="svelte-1elxaub"><path d="M1.2 4.8l5.4 5.4M6.6 4.8l-5.4 5.4M11.8 4.2l3.6 6.2h-7.2Z"></path></svg></button> <button><svg class="sun svelte-1elxaub" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3.5V1.5M8 14.5v-2M3.5 8h-2M14.5 8h-2M4.8 4.8 3.4 3.4M12.6 12.6l-1.4-1.4M4.8 11.2l-1.4 1.4M12.6 3.4l-1.4 1.4"></path><circle cx="8" cy="8" r="2.6"></circle></svg> <svg class="moon svelte-1elxaub" viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 9.5A5.5 5.5 0 1 1 6.5 2.5a4.5 4.5 0 0 0 7 7Z"></path></svg></button></div></header>`);function G(t,n){d(n,!0);let i=y(n,`height`,15,0),l=b(!1);var _=W(),v=r(o(_),2),x=e=>{var t=U(),r=o(t);p(r,()=>n.center),h(t),c(e,t)};w(v,e=>{n.center&&e(x)});var C=r(v,2),T=o(C),E=r(T,2);let k;h(C),h(_),u(()=>{S(T,`aria-pressed`,D.symbols),k=m(E,1,`btn icon svelte-1elxaub`,null,k,{switched:s(l)}),S(E,`aria-label`,O.name===`night`?`Switch to light mode`:`Switch to dark mode`)}),e(`click`,T,()=>D.toggleSymbols()),e(`click`,E,()=>{a(l,!0),O.toggle()}),g(_,`clientHeight`,i),c(t,_),f()}v([`click`]);export{k as a,j as i,H as n,L as o,N as r,G as t};