import 'dart:convert';
import 'package:material_ui/material_ui.dart';
import 'package:webview_flutter/webview_flutter.dart';
import '../../core/theme/app_tokens.dart';

class Panorama360View extends StatefulWidget {
  const Panorama360View({
    super.key,
    required this.imageUrl4k,
    required this.imageUrl2k,
    this.baseUrl,
  });

  final String imageUrl4k;
  final String imageUrl2k;
  final String? baseUrl;

  @override
  State<Panorama360View> createState() => _Panorama360ViewState();
}

class _Panorama360ViewState extends State<Panorama360View> {
  late final WebViewController _controller;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(Colors.black)
      ..setNavigationDelegate(
        NavigationDelegate(
          onPageFinished: (_) {
            if (mounted) setState(() => _loading = false);
          },
        ),
      );
    _loadViewerHtml();
  }

  @override
  void didUpdateWidget(covariant Panorama360View oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.imageUrl4k != widget.imageUrl4k ||
        oldWidget.imageUrl2k != widget.imageUrl2k ||
        oldWidget.baseUrl != widget.baseUrl) {
      setState(() => _loading = true);
      _loadViewerHtml();
    }
  }

  void _loadViewerHtml() {
    final safeUrl4kJson = jsonEncode(widget.imageUrl4k);
    final safeUrl2kJson = jsonEncode(widget.imageUrl2k);
    final html = '''
<!doctype html>
<html>
<head>
  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
  <style>
    html, body, canvas { margin:0; padding:0; width:100%; height:100%; overflow:hidden; background:#000; touch-action:none; }
    #hud { position:fixed; top:68px; left:50%; transform:translateX(-50%); background:rgba(20,20,24,0.82); color:#f5f5f7; border:1px solid rgba(255,255,255,0.16); border-radius:999px; padding:6px 14px; font:600 11px/1 system-ui,-apple-system,sans-serif; backdrop-filter:blur(8px); transition:opacity 0.4s ease; white-space:nowrap; pointer-events:none; }
  </style>
</head>
<body>
<canvas id="c"></canvas>
<div id="hud">Loading 360° sphere...</div>
<script>
(function(){
  const hud = document.getElementById('hud');
  const canvas = document.getElementById('c');
  const gl = canvas.getContext('webgl2', { antialias:true, alpha:false }) || canvas.getContext('webgl', { antialias:true, alpha:false });
  if (!gl) { hud.textContent = 'WebGL unavailable'; return; }
  const isGL2 = (typeof WebGL2RenderingContext !== 'undefined') && (gl instanceof WebGL2RenderingContext);

  const vsSrc = isGL2
    ? '#version 300 es\\nin vec2 a_pos;out vec2 v_ndc;void main(){v_ndc=a_pos;gl_Position=vec4(a_pos,0.0,1.0);}'
    : 'attribute vec2 a_pos;varying vec2 v_ndc;void main(){v_ndc=a_pos;gl_Position=vec4(a_pos,0.0,1.0);}';

  const fsSrc = isGL2
    ? '#version 300 es\\nprecision highp float;in vec2 v_ndc;out vec4 fragColor;uniform sampler2D u_tex;uniform float u_yaw,u_pitch,u_tanHalfFov,u_aspect;const float PI=3.141592653589793;void main(){vec3 r=normalize(vec3(v_ndc.x*u_aspect*u_tanHalfFov,v_ndc.y*u_tanHalfFov,1.0));float cp=cos(u_pitch),sp=sin(u_pitch);vec3 rp=vec3(r.x,r.y*cp+r.z*sp,-r.y*sp+r.z*cp);float cy=cos(u_yaw),sy=sin(u_yaw);vec3 d=vec3(rp.x*cy+rp.z*sy,rp.y,-rp.x*sy+rp.z*cy);vec2 uv=vec2(0.5+atan(d.x,d.z)/(2.0*PI),0.5-asin(clamp(d.y,-1.0,1.0))/PI);vec2 dx=dFdx(uv),dy=dFdy(uv);if(abs(dx.x)>0.5)dx.x-=sign(dx.x);if(abs(dy.x)>0.5)dy.x-=sign(dy.x);fragColor=textureGrad(u_tex,uv,dx,dy);}'
    : 'precision highp float;varying vec2 v_ndc;uniform sampler2D u_tex;uniform float u_yaw,u_pitch,u_tanHalfFov,u_aspect;const float PI=3.141592653589793;void main(){vec3 r=normalize(vec3(v_ndc.x*u_aspect*u_tanHalfFov,v_ndc.y*u_tanHalfFov,1.0));float cp=cos(u_pitch),sp=sin(u_pitch);vec3 rp=vec3(r.x,r.y*cp+r.z*sp,-r.y*sp+r.z*cp);float cy=cos(u_yaw),sy=sin(u_yaw);vec3 d=vec3(rp.x*cy+rp.z*sy,rp.y,-rp.x*sy+rp.z*cy);vec2 uv=vec2(0.5+atan(d.x,d.z)/(2.0*PI),0.5-asin(clamp(d.y,-1.0,1.0))/PI);gl_FragColor=texture2D(u_tex,uv);}';

  function compile(t, s){
    const sh = gl.createShader(t);
    gl.shaderSource(sh, s);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      hud.textContent = 'Shader error: ' + (gl.getShaderInfoLog(sh) || 'compile failed');
      return null;
    }
    return sh;
  }
  const vs = compile(gl.VERTEX_SHADER, vsSrc);
  const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) return;
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    hud.textContent = 'Program link error';
    return;
  }

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,1,1]), gl.STATIC_DRAW);

  const aPos = gl.getAttribLocation(prog, 'a_pos');
  const uTex = gl.getUniformLocation(prog, 'u_tex');
  const uYaw = gl.getUniformLocation(prog, 'u_yaw');
  const uPitch = gl.getUniformLocation(prog, 'u_pitch');
  const uTan = gl.getUniformLocation(prog, 'u_tanHalfFov');
  const uAsp = gl.getUniformLocation(prog, 'u_aspect');

  let yaw = 0, pitch = 0, fov = 75, targetFov = 75, vy = 0, vp = 0, ready = false, dirty = true;
  const maxPitch = 88 * Math.PI / 180;
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([12,12,14,255]));

  function resize(){
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(window.innerWidth * dpr));
    const h = Math.max(1, Math.floor(window.innerHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; dirty = true; }
  }
  window.addEventListener('resize', resize);
  resize();

  const maxTexSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096;
  const targetUrl = maxTexSize >= 4096 ? $safeUrl4kJson : $safeUrl2kJson;

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = function(){
    try {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      if (isGL2) {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.generateMipmap(gl.TEXTURE_2D);
      } else {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      }
      ready = true;
      dirty = true;
      resize();
      hud.textContent = '360° Sphere · Drag to look · Pinch to zoom';
      setTimeout(() => { hud.style.opacity = '0'; }, 2400);
    } catch (e) {
      hud.textContent = 'WebGL texture error: ' + (e && e.message ? e.message : String(e));
    }
  };
  img.onerror = function(){ hud.textContent = 'Failed to load 360° image'; };
  img.src = targetUrl;

  const pts = new Map();
  let pinchDist = null, lastTap = 0;
  canvas.addEventListener('pointerdown', (e) => {
    const now = Date.now();
    if (now - lastTap < 280) { yaw = 0; pitch = 0; targetFov = 75; vy = 0; vp = 0; dirty = true; }
    lastTap = now;
    canvas.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    vy = 0; vp = 0;
    if (pts.size === 2) {
      const a = Array.from(pts.values());
      pinchDist = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
    } else { pinchDist = null; }
  });
  canvas.addEventListener('pointermove', (e) => {
    const prev = pts.get(e.pointerId);
    if (!prev) return;
    const next = { x: e.clientX, y: e.clientY };
    pts.set(e.pointerId, next);
    if (pts.size === 2) {
      const a = Array.from(pts.values());
      const d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
      if (pinchDist !== null && d > 10) {
        targetFov = Math.max(25, Math.min(110, targetFov + (pinchDist - d) * 0.16));
        dirty = true;
      }
      pinchDist = d;
      return;
    }
    const radPerPx = (fov * Math.PI / 180) / Math.max(200, window.innerHeight) * 1.1;
    const dyaw = -(next.x - prev.x) * radPerPx;
    const dpitch = (next.y - prev.y) * radPerPx;
    yaw += dyaw;
    pitch = Math.max(-maxPitch, Math.min(maxPitch, pitch + dpitch));
    vy = dyaw * 32; vp = dpitch * 32; dirty = true;
  });
  function up(e){ pts.delete(e.pointerId); if (pts.size < 2) pinchDist = null; }
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);

  let lastT = performance.now();
  function loop(now){
    const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
    lastT = now;
    resize();
    if (Math.abs(fov - targetFov) > 0.05) { fov += (targetFov - fov) * Math.min(1, dt * 14); dirty = true; }
    if (pts.size === 0 && (Math.abs(vy) > 0.0003 || Math.abs(vp) > 0.0003)) {
      yaw += vy * dt; pitch = Math.max(-maxPitch, Math.min(maxPitch, pitch + vp * dt));
      const d = Math.exp(-7 * dt); vy *= d; vp *= d; dirty = true;
    }
    if (dirty && ready && canvas.width > 1 && canvas.height > 1) {
      dirty = false;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(uTex, 0);
      gl.uniform1f(uYaw, yaw);
      gl.uniform1f(uPitch, pitch);
      gl.uniform1f(uTan, Math.tan(fov * Math.PI / 360));
      gl.uniform1f(uAsp, canvas.width / Math.max(1, canvas.height));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();
</script>
</body>
</html>
''';
    _controller.loadHtmlString(html, baseUrl: widget.baseUrl);
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Stack(
      children: [
        WebViewWidget(controller: _controller),
        if (_loading)
          Center(
            child: CircularProgressIndicator(color: p.accent),
          ),
      ],
    );
  }
}
