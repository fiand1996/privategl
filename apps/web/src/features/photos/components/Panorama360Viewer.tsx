import {
  Compass,
  Loader2,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../../common/lib/api-client";

interface Panorama360ViewerProps {
  photoId: string;
  updatedAt: string;
  filename: string;
  fallbackUrl: string;
  hideHud?: boolean;
  onExit360?: () => void;
}

const VERTEX_SHADER_300 = `#version 300 es
in vec2 a_pos;
out vec2 v_ndc;
void main() {
  v_ndc = a_pos;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_300 = `#version 300 es
precision highp float;
in vec2 v_ndc;
out vec4 fragColor;

uniform sampler2D u_tex;
uniform float u_yaw;
uniform float u_pitch;
uniform float u_tanHalfFov;
uniform float u_aspect;

const float PI = 3.14159265358979323846;

void main() {
  vec3 rayCam = normalize(vec3(
    v_ndc.x * u_aspect * u_tanHalfFov,
    v_ndc.y * u_tanHalfFov,
    1.0
  ));

  float cp = cos(u_pitch);
  float sp = sin(u_pitch);
  vec3 rayPitch = vec3(
    rayCam.x,
    rayCam.y * cp + rayCam.z * sp,
    -rayCam.y * sp + rayCam.z * cp
  );

  float cy = cos(u_yaw);
  float sy = sin(u_yaw);
  vec3 dir = vec3(
    rayPitch.x * cy + rayPitch.z * sy,
    rayPitch.y,
    -rayPitch.x * sy + rayPitch.z * cy
  );

  float lon = atan(dir.x, dir.z);
  float lat = asin(clamp(dir.y, -1.0, 1.0));
  vec2 uv = vec2(0.5 + lon / (2.0 * PI), 0.5 - lat / PI);

  vec2 ddx = dFdx(uv);
  vec2 ddy = dFdy(uv);
  if (abs(ddx.x) > 0.5) ddx.x -= sign(ddx.x);
  if (abs(ddy.x) > 0.5) ddy.x -= sign(ddy.x);

  fragColor = textureGrad(u_tex, uv, ddx, ddy);
}
`;

const VERTEX_SHADER_100 = `
attribute vec2 a_pos;
varying vec2 v_ndc;
void main() {
  v_ndc = a_pos;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_100 = `
precision highp float;
varying vec2 v_ndc;

uniform sampler2D u_tex;
uniform float u_yaw;
uniform float u_pitch;
uniform float u_tanHalfFov;
uniform float u_aspect;

const float PI = 3.14159265358979323846;

void main() {
  vec3 rayCam = normalize(vec3(
    v_ndc.x * u_aspect * u_tanHalfFov,
    v_ndc.y * u_tanHalfFov,
    1.0
  ));

  float cp = cos(u_pitch);
  float sp = sin(u_pitch);
  vec3 rayPitch = vec3(
    rayCam.x,
    rayCam.y * cp + rayCam.z * sp,
    -rayCam.y * sp + rayCam.z * cp
  );

  float cy = cos(u_yaw);
  float sy = sin(u_yaw);
  vec3 dir = vec3(
    rayPitch.x * cy + rayPitch.z * sy,
    rayPitch.y,
    -rayPitch.x * sy + rayPitch.z * cy
  );

  float lon = atan(dir.x, dir.z);
  float lat = asin(clamp(dir.y, -1.0, 1.0));
  vec2 uv = vec2(0.5 + lon / (2.0 * PI), 0.5 - lat / PI);

  gl_FragColor = texture2D(u_tex, uv);
}
`;

const DEFAULT_FOV_DEG = 75;
const MIN_FOV_DEG = 25;
const MAX_FOV_DEG = 110;
const MAX_PITCH_RAD = (88 * Math.PI) / 180;

function compileShader(
  gl: WebGLRenderingContext | WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createProgram(
  gl: WebGLRenderingContext | WebGL2RenderingContext,
  vsSource: string,
  fsSource: string,
): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSource);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

function clampFov(fov: number): number {
  return Math.max(MIN_FOV_DEG, Math.min(MAX_FOV_DEG, fov));
}

function clampPitch(pitch: number): number {
  return Math.max(-MAX_PITCH_RAD, Math.min(MAX_PITCH_RAD, pitch));
}

export const Panorama360Viewer: React.FC<Panorama360ViewerProps> = ({
  photoId,
  updatedAt,
  filename,
  fallbackUrl,
  hideHud = false,
  onExit360,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [loading, setLoading] = useState(true);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [fovDisplay, setFovDisplay] = useState(DEFAULT_FOV_DEG);
  const [autoRotate, setAutoRotate] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const cameraRef = useRef({
    yaw: 0,
    pitch: 0,
    fovDeg: DEFAULT_FOV_DEG,
    targetFovDeg: DEFAULT_FOV_DEG,
    velYaw: 0,
    velPitch: 0,
    autoRotate: false,
    dirty: true,
  });

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchDistRef = useRef<number | null>(null);

  useEffect(() => {
    cameraRef.current.autoRotate = autoRotate;
    cameraRef.current.dirty = true;
  }, [autoRotate]);

  const resetView = useCallback(() => {
    cameraRef.current.yaw = 0;
    cameraRef.current.pitch = 0;
    cameraRef.current.fovDeg = DEFAULT_FOV_DEG;
    cameraRef.current.targetFovDeg = DEFAULT_FOV_DEG;
    cameraRef.current.velYaw = 0;
    cameraRef.current.velPitch = 0;
    cameraRef.current.dirty = true;
    setFovDisplay(DEFAULT_FOV_DEG);
  }, []);

  const adjustFov = useCallback((deltaDeg: number) => {
    const next = clampFov(Math.round(cameraRef.current.targetFovDeg + deltaDeg));
    cameraRef.current.targetFovDeg = next;
    cameraRef.current.dirty = true;
    setFovDisplay(next);
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    cameraRef.current = {
      yaw: 0,
      pitch: 0,
      fovDeg: DEFAULT_FOV_DEG,
      targetFovDeg: DEFAULT_FOV_DEG,
      velYaw: 0,
      velPitch: 0,
      autoRotate: false,
      dirty: true,
    };
    setAutoRotate(false);
    setFovDisplay(DEFAULT_FOV_DEG);
    setLoading(true);
    setWebglError(null);

    let disposed = false;
    let rafId = 0;
    let textureReady = false;

    const gl2 = canvas.getContext("webgl2", {
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    const isWebGL2 = Boolean(gl2);
    const gl: WebGLRenderingContext | WebGL2RenderingContext | null =
      gl2 ??
      canvas.getContext("webgl", {
        antialias: true,
        alpha: false,
      });

    if (!gl) {
      setLoading(false);
      setWebglError("WebGL is unavailable in this browser.");
      return;
    }

    const program = createProgram(
      gl,
      isWebGL2 ? VERTEX_SHADER_300 : VERTEX_SHADER_100,
      isWebGL2 ? FRAGMENT_SHADER_300 : FRAGMENT_SHADER_100,
    );

    if (!program) {
      setLoading(false);
      setWebglError("Failed to initialize 360° shader.");
      return;
    }

    const quadBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    );

    const aPosLoc = gl.getAttribLocation(program, "a_pos");
    const uTexLoc = gl.getUniformLocation(program, "u_tex");
    const uYawLoc = gl.getUniformLocation(program, "u_yaw");
    const uPitchLoc = gl.getUniformLocation(program, "u_pitch");
    const uTanHalfFovLoc = gl.getUniformLocation(program, "u_tanHalfFov");
    const uAspectLoc = gl.getUniformLocation(program, "u_aspect");

    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    // 1x1 dark placeholder pixel until equirectangular texture uploads
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([16, 16, 20, 255]),
    );

    const syncCanvasSize = () => {
      if (disposed) return;
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const nextW = Math.max(1, Math.floor(rect.width * dpr));
      const nextH = Math.max(1, Math.floor(rect.height * dpr));
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
        cameraRef.current.dirty = true;
      }
    };

    syncCanvasSize();
    const resizeObserver = new ResizeObserver(syncCanvasSize);
    resizeObserver.observe(container);

    const maxGpuTex = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096;
    const safeMaxWidth =
      maxGpuTex >= 8192 ? 8192 : maxGpuTex >= 4096 ? 4096 : 2048;

    const img = new Image();
    img.decoding = "async";
    img.src = api.photos.getFileUrl(photoId, updatedAt, {
      maxWidth: safeMaxWidth,
    });

    img.onload = () => {
      if (disposed) return;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

      if (isWebGL2) {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(
          gl.TEXTURE_2D,
          gl.TEXTURE_MIN_FILTER,
          gl.LINEAR_MIPMAP_LINEAR,
        );
        gl.generateMipmap(gl.TEXTURE_2D);
      } else {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      }

      textureReady = true;
      cameraRef.current.dirty = true;
      setLoading(false);
    };

    img.onerror = () => {
      if (disposed) return;
      setLoading(false);
      setWebglError("Could not load equirectangular texture.");
    };

    const handleContextLost = (ev: Event) => {
      ev.preventDefault();
      if (!disposed) {
        setWebglError("WebGL context lost.");
      }
    };
    canvas.addEventListener("webglcontextlost", handleContextLost);

    let lastTime = performance.now();

    const renderFrame = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const cam = cameraRef.current;

      if (Math.abs(cam.fovDeg - cam.targetFovDeg) > 0.05) {
        cam.fovDeg += (cam.targetFovDeg - cam.fovDeg) * Math.min(1, dt * 14);
        cam.dirty = true;
      } else if (cam.fovDeg !== cam.targetFovDeg) {
        cam.fovDeg = cam.targetFovDeg;
        cam.dirty = true;
      }

      if (pointersRef.current.size === 0) {
        if (Math.abs(cam.velYaw) > 0.0002 || Math.abs(cam.velPitch) > 0.0002) {
          cam.yaw += cam.velYaw * dt;
          cam.pitch = clampPitch(cam.pitch + cam.velPitch * dt);
          const damping = Math.exp(-7 * dt);
          cam.velYaw *= damping;
          cam.velPitch *= damping;
          cam.dirty = true;
        } else if (cam.autoRotate && textureReady) {
          cam.yaw += 0.14 * dt;
          cam.dirty = true;
        }
      }

      if (cam.dirty && textureReady) {
        cam.dirty = false;
        const w = canvas.width;
        const h = canvas.height;
        gl.viewport(0, 0, w, h);
        gl.useProgram(program);

        gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
        gl.enableVertexAttribArray(aPosLoc);
        gl.vertexAttribPointer(aPosLoc, 2, gl.FLOAT, false, 0, 0);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.uniform1i(uTexLoc, 0);
        gl.uniform1f(uYawLoc, cam.yaw);
        gl.uniform1f(uPitchLoc, cam.pitch);
        gl.uniform1f(
          uTanHalfFovLoc,
          Math.tan(((cam.fovDeg * Math.PI) / 180) * 0.5),
        );
        gl.uniform1f(uAspectLoc, w / Math.max(1, h));

        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      img.onload = null;
      img.onerror = null;
      gl.deleteTexture(texture);
      gl.deleteBuffer(quadBuffer);
      gl.deleteProgram(program);
    };
  }, [photoId, updatedAt]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    cameraRef.current.velYaw = 0;
    cameraRef.current.velPitch = 0;
    if (autoRotate) setAutoRotate(false);
    setIsDragging(true);

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      pinchDistRef.current = Math.hypot(
        pts[0].x - pts[1].x,
        pts[0].y - pts[1].y,
      );
    } else {
      pinchDistRef.current = null;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const prev = pointersRef.current.get(e.pointerId);
    if (!prev) return;
    e.stopPropagation();

    const next = { x: e.clientX, y: e.clientY };
    pointersRef.current.set(e.pointerId, next);

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (pinchDistRef.current !== null && dist > 10) {
        const delta = pinchDistRef.current - dist;
        const nextFov = clampFov(
          cameraRef.current.targetFovDeg + delta * 0.16,
        );
        cameraRef.current.targetFovDeg = nextFov;
        cameraRef.current.dirty = true;
        setFovDisplay(Math.round(nextFov));
      }
      pinchDistRef.current = dist;
      return;
    }

    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const height = Math.max(200, containerRef.current?.clientHeight || 600);
    const fovRad = (cameraRef.current.fovDeg * Math.PI) / 180;
    const radPerPx = (fovRad / height) * 1.1;

    const dYaw = -dx * radPerPx;
    const dPitch = dy * radPerPx;

    cameraRef.current.yaw += dYaw;
    cameraRef.current.pitch = clampPitch(cameraRef.current.pitch + dPitch);
    cameraRef.current.velYaw = dYaw * 36;
    cameraRef.current.velPitch = dPitch * 36;
    cameraRef.current.dirty = true;
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    e.stopPropagation();
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchDistRef.current = null;
    }
    if (pointersRef.current.size === 0) {
      setIsDragging(false);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (Math.abs(e.deltaY) < 1) return;
    const next = clampFov(cameraRef.current.targetFovDeg + e.deltaY * 0.045);
    cameraRef.current.targetFovDeg = next;
    cameraRef.current.dirty = true;
    setFovDisplay(Math.round(next));
  };

  if (webglError) {
    return (
      <div className="relative flex h-full w-full items-center justify-center">
        <img
          src={fallbackUrl}
          alt={filename}
          draggable={false}
          className="max-h-full max-w-full rounded-xl shadow-2xl object-contain select-none"
        />
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 rounded-full border border-border-default bg-elevated/92 px-3.5 py-1.5 text-xs text-content-secondary shadow-lg backdrop-blur-md">
          <Compass className="h-3.5 w-3.5 text-warning" />
          <span>{webglError}</span>
          {onExit360 && (
            <button
              type="button"
              onClick={onExit360}
              className="ml-1 rounded-full bg-surface-hover px-2 py-0.5 text-[11px] font-medium text-content-primary cursor-pointer"
            >
              2D Flat
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onWheel={handleWheel}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest("button")) return;
        e.stopPropagation();
        resetView();
      }}
      className={`relative h-full w-full overflow-hidden rounded-xl border border-border-subtle bg-canvas shadow-2xl touch-none select-none ${
        isDragging ? "cursor-grabbing" : "cursor-grab"
      }`}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />

      {loading && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-canvas/60 backdrop-blur-xs">
          <div className="flex items-center gap-2 rounded-full border border-border-default bg-elevated/92 px-4 py-2 text-xs font-medium text-content-primary shadow-xl">
            <Loader2 className="h-4 w-4 animate-spin text-accent" />
            <span>Loading 360° panorama...</span>
          </div>
        </div>
      )}

      {!hideHud && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1 rounded-full border border-border-default bg-elevated/90 px-2.5 py-1 text-xs text-content-primary shadow-xl backdrop-blur-md">
          <span className="inline-flex items-center gap-1 px-1.5 font-semibold text-accent">
            <Compass className="h-3.5 w-3.5" />
            <span>360°</span>
          </span>

          <span className="hidden sm:inline font-mono text-[11px] text-content-muted px-1">
            {fovDisplay}°
          </span>

          <div className="h-3.5 w-px bg-border-default mx-0.5" />

          <button
            type="button"
            onClick={() => adjustFov(10)}
            className="h-7 w-7 rounded-full flex items-center justify-center text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
            title="Zoom Out (Wider FOV)"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => adjustFov(-10)}
            className="h-7 w-7 rounded-full flex items-center justify-center text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
            title="Zoom In (Narrower FOV)"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={resetView}
            className="h-7 w-7 rounded-full flex items-center justify-center text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
            title="Reset 360° View (Double-click)"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setAutoRotate((prev) => !prev)}
            className={`h-7 px-2 rounded-full flex items-center gap-1 text-[11px] font-medium transition-colors cursor-pointer ${
              autoRotate
                ? "bg-accent text-accent-foreground"
                : "text-content-secondary hover:text-content-primary hover:bg-surface-hover"
            }`}
            title={autoRotate ? "Pause Auto-Orbit" : "Auto-Orbit 360°"}
          >
            {autoRotate ? (
              <Pause className="h-3 w-3" />
            ) : (
              <Play className="h-3 w-3" />
            )}
            <span className="hidden md:inline">Orbit</span>
          </button>

          {onExit360 && (
            <>
              <div className="h-3.5 w-px bg-border-default mx-0.5" />
              <button
                type="button"
                onClick={onExit360}
                className="h-7 px-2.5 rounded-full flex items-center gap-1 text-[11px] font-medium text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
                title="Switch to 2D Flat View"
              >
                <Maximize2 className="h-3 w-3" />
                <span>2D</span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
