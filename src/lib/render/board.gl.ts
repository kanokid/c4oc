import { COLS, ROWS } from '#lib/game/rules.ts';
import { shaderRamps, type Theme } from './palette';

/* The board on the GPU, printed as hackclub/phantom's wheel is printed: each
   part is flat paint under a gentle fall of light from up and to the left,
   picked out with a light edge where it faces that light and a dark one where
   it turns away, and anything standing off something else casts a flat
   shadow down and to the right. The board's face stands in front of the
   pieces, so it shades their upper-left as they sit in their holes.

   Every pixel's light is then printed on an eight-step ramp of its ink,
   choosing between neighbouring steps with a 4x4 Bayer matrix. The canvas is
   drawn at one pixel to a cell (two CSS px) and scaled up without smoothing,
   so cells stay hard squares.

   All positions handed in are in cells, measured from the canvas's top left. */

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

const VERTEX = `#version 300 es
in vec2 corner;
void main() { gl_Position = vec4(corner, 0.0, 1.0); }`;

const FRAGMENT = `#version 300 es
precision highp float;

uniform vec2 uSize;        // canvas, in cells
uniform vec2 uOrigin;      // board's top-left, in cells
uniform float uC;          // one column's width, in cells
uniform float uCells[${COLS * ROWS}]; // piece (0 none, 1 red, 2 yellow) + 4 if it is part of the win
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

const float BAYER[16] = float[16](${BAYER4.map((v) => ((v + 0.5) / 16).toFixed(5)).join(',')});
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
}`;

export type Layout = {
	/** Canvas size, in cells. */
	width: number;
	height: number;
	/** Board's top-left, in cells. */
	x: number;
	y: number;
	/** One column's width, in cells. */
	c: number;
};

export type Piece = { x: number; y: number; player: number } | null;

export type BoardFrame = {
	/** Per cell: 0 empty, 1 red, 2 yellow, plus 4 if it is part of the win. */
	cells: Float32Array;
	fall: Piece;
	hover: Piece;
	ghost: { col: number; row: number; player: number } | null;
	glow: number;
	dim: number;
	wave: number;
	waveLight: number;
	/** Shapes on the pieces, for telling red from yellow without colour. */
	symbols: boolean;
};

export type BoardRenderer = {
	setTheme(theme: Theme): void;
	draw(layout: Layout, frame: BoardFrame): void;
	destroy(): void;
};

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
	const shader = gl.createShader(type);
	if (!shader) throw new Error('Could not make a shader.');
	gl.shaderSource(shader, source);
	gl.compileShader(shader);
	if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
		throw new Error(gl.getShaderInfoLog(shader) ?? 'The board shader did not compile.');
	}
	return shader;
}

/** A board drawn into `canvas`. Throws where there is no WebGL 2. */
export function createBoardRenderer(canvas: HTMLCanvasElement): BoardRenderer {
	const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false });
	if (!gl) throw new Error('No WebGL 2 here.');

	const program = gl.createProgram();
	gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
	gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
	gl.linkProgram(program);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
		throw new Error(gl.getProgramInfoLog(program) ?? 'The board shader did not link.');
	}
	gl.useProgram(program);

	const quad = gl.createBuffer();
	gl.bindBuffer(gl.ARRAY_BUFFER, quad);
	gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
	const corner = gl.getAttribLocation(program, 'corner');
	gl.enableVertexAttribArray(corner);
	gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

	const u = (name: string) => gl.getUniformLocation(program, name);
	const loc = {
		size: u('uSize'),
		origin: u('uOrigin'),
		c: u('uC'),
		cells: u('uCells'),
		fall: u('uFall'),
		hover: u('uHover'),
		ghost: u('uGhost'),
		glow: u('uGlow'),
		dim: u('uDim'),
		wave: u('uWave'),
		waveLight: u('uWaveLight'),
		theme: u('uTheme'),
		waveSign: u('uWaveSign'),
		ramps: u('uRamps'),
		symbols: u('uSymbols')
	};

	const piece = (p: Piece): [number, number, number] => (p ? [p.x, p.y, p.player] : [0, 0, 0]);

	return {
		setTheme(theme) {
			gl.uniform4f(loc.theme, theme.pageLight, theme.pageFall, theme.shadow, theme.edge);
			gl.uniform1f(loc.waveSign, theme.waveSign);
			gl.uniform3fv(loc.ramps, new Float32Array(shaderRamps(theme).flat()));
		},
		draw(layout, frame) {
			if (canvas.width !== layout.width || canvas.height !== layout.height) {
				canvas.width = layout.width;
				canvas.height = layout.height;
			}
			gl.viewport(0, 0, layout.width, layout.height);
			gl.uniform2f(loc.size, layout.width, layout.height);
			gl.uniform2f(loc.origin, layout.x, layout.y);
			gl.uniform1f(loc.c, layout.c);
			gl.uniform1fv(loc.cells, frame.cells);
			gl.uniform3f(loc.fall, ...piece(frame.fall));
			gl.uniform3f(loc.hover, ...piece(frame.hover));
			gl.uniform3f(
				loc.ghost,
				...((frame.ghost ? [frame.ghost.col, frame.ghost.row, frame.ghost.player] : [0, 0, 0]) as [number, number, number])
			);
			gl.uniform1f(loc.glow, frame.glow);
			gl.uniform1f(loc.dim, frame.dim);
			gl.uniform1f(loc.wave, frame.wave);
			gl.uniform1f(loc.waveLight, frame.waveLight);
			gl.uniform1f(loc.symbols, frame.symbols ? 1 : 0);
			gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
		},
		destroy() {
			gl.deleteBuffer(quad);
			gl.deleteProgram(program);
			gl.getExtension('WEBGL_lose_context')?.loseContext();
		}
	};
}
