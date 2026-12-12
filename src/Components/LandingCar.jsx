import { useEffect, useRef, useState } from "react";
import * as THREE from "three"; // npm install three
import { motion} from "framer-motion";

const LOOP = 17; // seconds
const clamp = (x) => Math.min(1, Math.max(0, x));
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/* Car side profile (x along length, y up) */
const PROF = [[-2,.3],[2,.3],[2,.62],[1.55,.78],[.95,.86],[.45,1.32],[-.7,1.32],[-1.35,.9],[-2,.8]];
/* Where each logic block sits on the paper (x, z in world units), in signal-flow order */
const SLOTS = [[-3,-1.7],[-1.5,-1.7],[0,-1.7],[1.5,-1.7],[3,-1.7],[-2.5,1.9],[-.8,1.9]];
const LABELS = ["REQ", "MODEL", "MODE?", "CTRL", "I/O", "OK?", "ECU"];
const DECISION = new Set([2, 5]);

/* Paper texture: 8 x 5 units drawn at 256 px per unit */
function drawPaper(sheetTitle) {
  const c = document.createElement("canvas");
  c.width = 2048; c.height = 1280;
  const x = c.getContext("2d");
  x.fillStyle = "#0b2a4a"; x.fillRect(0, 0, 2048, 1280);
  const grid = (step, a) => {
    x.strokeStyle = `rgba(150,210,255,${a})`; x.lineWidth = 1;
    for (let i = 0; i <= 2048; i += step) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 1280); x.stroke(); }
    for (let j = 0; j <= 1280; j += step) { x.beginPath(); x.moveTo(0, j); x.lineTo(2048, j); x.stroke(); }
  };
  grid(32, 0.07); grid(160, 0.18);
  x.strokeStyle = "rgba(190,230,255,.75)"; x.lineWidth = 3; x.strokeRect(40, 40, 1968, 1200);

  const px = (X) => 1024 + X * 256, py = (Y) => 900 - Y * 256;
  x.strokeStyle = "#dff6ff"; x.lineWidth = 4; x.lineJoin = "round";
  x.beginPath(); PROF.forEach(([X, Y], i) => (i ? x.lineTo(px(X), py(Y)) : x.moveTo(px(X), py(Y)))); x.closePath(); x.stroke();
  x.beginPath(); [[-.55,.95],[-.1,1.25],[.4,1.25],[.8,.95]].forEach(([X, Y], i) => (i ? x.lineTo(px(X), py(Y)) : x.moveTo(px(X), py(Y)))); x.closePath(); x.stroke();
  [-1.2, 1.2].forEach((X) => { x.beginPath(); x.arc(px(X), py(.38), 97, 0, 6.3); x.stroke(); x.beginPath(); x.arc(px(X), py(.38), 40, 0, 6.3); x.stroke(); });

  // dimension line + centreline
  x.lineWidth = 2; x.strokeStyle = "rgba(255,180,84,.9)"; x.fillStyle = "rgba(255,180,84,.95)"; x.font = "26px monospace"; x.textAlign = "center";
  x.beginPath(); x.moveTo(px(-2), 985); x.lineTo(px(2), 985); x.moveTo(px(-2), 960); x.lineTo(px(-2), 1010); x.moveTo(px(2), 960); x.lineTo(px(2), 1010); x.stroke();
  x.fillText("4000", 1024, 975);
  x.setLineDash([24, 10, 4, 10]); x.strokeStyle = "rgba(190,230,255,.5)";
  x.beginPath(); x.moveTo(1024, 520); x.lineTo(1024, 1010); x.stroke(); x.setLineDash([]);

  // logic block outlines the nodes will lift out of
  x.strokeStyle = "rgba(79,209,232,.9)"; x.fillStyle = "rgba(79,209,232,.9)"; x.lineWidth = 3; x.font = "24px monospace";
  SLOTS.forEach(([sx, sz], i) => {
    x.save(); x.translate((sx + 4) * 256, (sz + 2.5) * 256);
    x.setLineDash([12, 8]);
    if (DECISION.has(i)) { x.rotate(Math.PI / 4); x.strokeRect(-47, -47, 94, 94); x.rotate(-Math.PI / 4); }
    else x.strokeRect(-70, -41, 140, 82);
    x.setLineDash([]); x.fillText(LABELS[i], 0, 8); x.restore();
  });

  // title block
  x.strokeStyle = "rgba(190,230,255,.75)"; x.lineWidth = 2; x.strokeRect(1560, 1070, 430, 140);
  x.beginPath(); x.moveTo(1560, 1130); x.lineTo(1990, 1130); x.stroke();
  x.fillStyle = "#dff6ff"; x.textAlign = "left"; x.font = "30px monospace"; x.fillText(sheetTitle, 1580, 1110);
  x.font = "22px monospace"; x.fillStyle = "rgba(190,230,255,.8)"; x.fillText("sheet 1 of 1    rev A", 1580, 1176);
  return c;
}

export default function BlueprintToCar({
  title = "From Code to Circuit. We Make Quality Happen.",
  subtitle = "End-to-end testing, automation, and embedded systems validation for technology that works.",
  sheetTitle = "Vehicle control unit",
  height = "min(100vh, 760px)",
}) {
  const hostRef = useRef(null);
  const progRef = useRef(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch (e) { setFailed(true); return; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    const world = new THREE.Group();
    scene.add(world);

    const CYAN = 0x4fd1e8, AMBER = 0xffb454;
    const lineMat = (c) => new THREE.LineBasicMaterial({ color: c, transparent: true });

    const grid = new THREE.GridHelper(16, 32, 0x24465a, 0x13202b);
    grid.material.transparent = true;
    world.add(grid);

    /* Paper: two halves hinged in the middle, opens like a book lying on the floor */
    const paperTex = new THREE.CanvasTexture(drawPaper(sheetTitle));
    paperTex.colorSpace = THREE.SRGBColorSpace;
    paperTex.anisotropy = 8;
    const paper = new THREE.Group();
    paper.position.y = 0.01;
    world.add(paper);
    const paperMats = [], hinges = [];
    [-1, 1].forEach((sign) => {
      const tex = paperTex.clone(); tex.needsUpdate = true;
      tex.repeat.set(0.5, 1); tex.offset.set(sign < 0 ? 0 : 0.5, 0);
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide });
      const geo = new THREE.PlaneGeometry(4, 5).rotateX(-Math.PI / 2).translate(sign * 2, 0, 0);
      const hinge = new THREE.Group();
      hinge.add(new THREE.Mesh(geo, mat));
      paper.add(hinge); hinges.push(hinge); paperMats.push(mat);
    });

    /* Car */
    const solidMat = new THREE.MeshStandardMaterial({ color: 0x0f1c27, metalness: 0.6, roughness: 0.35, transparent: true });
    const lightMat = new THREE.MeshBasicMaterial({ color: AMBER, transparent: true });
    const edgeLines = [], wheels = [];

    const shape = new THREE.Shape();
    PROF.forEach(([px, py], i) => (i ? shape.lineTo(px, py) : shape.moveTo(px, py)));
    shape.closePath();
    const bodyGeo = new THREE.ExtrudeGeometry(shape, { depth: 1.7, bevelEnabled: false });
    bodyGeo.translate(0, 0, -0.85);
    world.add(new THREE.Mesh(bodyGeo, solidMat));
    const body = new THREE.LineSegments(new THREE.EdgesGeometry(bodyGeo), lineMat(CYAN));
    world.add(body); edgeLines.push(body);

    const win = [[-.55,.95],[-.1,1.25],[.4,1.25],[.8,.95]], wv = [];
    [-0.86, 0.86].forEach((z) => win.forEach((p, i) => {
      const q = win[(i + 1) % win.length];
      wv.push(p[0], p[1], z, q[0], q[1], z);
    }));
    const winGeo = new THREE.BufferGeometry();
    winGeo.setAttribute("position", new THREE.Float32BufferAttribute(wv, 3));
    const winL = new THREE.LineSegments(winGeo, lineMat(CYAN));
    world.add(winL); edgeLines.push(winL);

    const wheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.28, 14).rotateX(Math.PI / 2);
    const wheelEdges = new THREE.EdgesGeometry(wheelGeo);
    [[-1.2,-.88],[-1.2,.88],[1.2,-.88],[1.2,.88]].forEach(([x, z]) => {
      const g = new THREE.Group();
      g.position.set(x, 0.38, z);
      const l = new THREE.LineSegments(wheelEdges, lineMat(CYAN));
      g.add(new THREE.Mesh(wheelGeo, solidMat), l);
      world.add(g); wheels.push(g); edgeLines.push(l);
    });
    [-0.6, 0.6].forEach((z) => {
      const hl = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 10), lightMat);
      hl.position.set(1.98, 0.58, z); world.add(hl);
    });

    /* Logic nodes: rise out of their outlines on the paper, link up, then converge into the car */
    const FLOATS = [[-3,2.4,-1.2],[-1.8,3.1,.6],[-.4,2.5,-1.5],[.9,3.2,.5],[2.2,2.6,-.5],[2.8,2.9,1.2],[.6,2.2,1.7]];
    const nodeBox = new THREE.EdgesGeometry(new THREE.BoxGeometry(0.55, 0.32, 0.06));
    const diamond = new THREE.EdgesGeometry(new THREE.BoxGeometry(0.36, 0.36, 0.06));
    const nodes = SLOTS.map(([sx, sz], i) => {
      const decision = DECISION.has(i);
      const obj = new THREE.LineSegments(decision ? diamond : nodeBox, lineMat(decision ? AMBER : CYAN));
      obj.userData = {
        decision,
        slot: new THREE.Vector3(sx, 0.03, sz),
        float: new THREE.Vector3(...FLOATS[i]),
        end: new THREE.Vector3(0.2 + (i - 3) * 0.14, 0.95, i % 2 ? 0.15 : -0.15),
      };
      world.add(obj);
      return obj;
    });
    const linkGeo = new THREE.BufferGeometry();
    linkGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(nodes.length * 3), 3));
    const link = new THREE.Line(linkGeo, lineMat(CYAN));
    world.add(link);
    const pulse = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 10), lightMat.clone());
    world.add(pulse);

    scene.add(new THREE.AmbientLight(0x6f8aa0, 0.8));
    const key = new THREE.DirectionalLight(0x9fe8f5, 1.2);
    key.position.set(4, 6, 5); scene.add(key);
    const glow = new THREE.PointLight(AMBER, 0, 6);
    glow.position.set(0.2, 1, 0); world.add(glow);

    /* Sizing, pointer parallax, visibility */
    let aspect = 1;
    const resize = () => {
      const w = host.clientWidth, h = host.clientHeight; aspect = w / h;
      renderer.setSize(w, h); camera.aspect = aspect; camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize); ro.observe(host); resize();
    const mouse = { x: 0, y: 0 };
    const onMove = (e) => {
      const r = host.getBoundingClientRect();
      mouse.x = ((e.clientX - r.left) / r.width - 0.5) * 2;
      mouse.y = ((e.clientY - r.top) / r.height - 0.5) * 2;
    };
    window.addEventListener("pointermove", onMove);
    let visible = true;
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
    io.observe(host);

    /* Timeline (seconds): 0-3 paper opens, 4-7.5 nodes lift off, 7.5-9 signal flows,
       9.3-12 nodes converge and the car draws, 11.5-14 solid fill, 16-17 fade out */
    const t0 = performance.now(), tmp = new THREE.Vector3(), base = new THREE.Vector3();
    const qFlat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    const qLook = new THREE.Quaternion();
    let raf, cx = 0, cy = 0;
    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      if (!visible) return;
      const T = reduced ? 13.5 : ((now - t0) / 1000) % LOOP;
      const g = 1 - ss(LOOP - 1, LOOP, T);
      const open = ss(0.2, 3.2, T), paperFade = ss(6, 9, T);
      const a2 = ss(7, 8.5, T), c = ss(9.3, 11.8, T), s = ss(11.5, 14, T);
      if (progRef.current) progRef.current.style.transform = `scaleX(${T / LOOP})`;

      // paper opens flat, then dims into the floor
      const th = 1.45 * (1 - open);
      hinges[0].rotation.z = -th; hinges[1].rotation.z = th;
      paperMats.forEach((m) => { m.opacity = g * ss(0, 0.6, T) * (1 - 0.82 * paperFade); });
      grid.material.opacity = g * 0.4 * paperFade;

      // car wireframe draws once the nodes converge
      const p = clamp((T - 9.3) / 2.8);
      edgeLines.forEach((l) => {
        const n = l.geometry.attributes.position.count;
        l.geometry.setDrawRange(0, Math.floor(p * n));
        l.material.opacity = g * (1 - 0.45 * s);
      });
      solidMat.opacity = g * s;
      lightMat.opacity = g * s;
      glow.intensity = g * s * 2.2;

      // nodes: paper outline -> floating -> into the car
      nodes.forEach((n, i) => {
        const { slot, float, end, decision } = n.userData;
        const u1 = ss(4 + i * 0.3, 6.4 + i * 0.3, T);
        const uc = ss(0, 1, clamp(c * 1.2 - i * 0.02));
        base.lerpVectors(slot, float, u1);
        n.position.lerpVectors(base, end, uc);
        n.scale.setScalar(Math.max(0.001, u1 * (1 - 0.75 * uc)));
        n.lookAt(camera.position);
        qLook.copy(n.quaternion);
        n.quaternion.slerpQuaternions(qFlat, qLook, u1);
        if (decision) n.rotateZ(Math.PI / 4);
        n.material.opacity = g * ss(4, 4.6, T) * (1 - 0.85 * c);
      });
      const pos = link.geometry.attributes.position;
      nodes.forEach((n, i) => pos.setXYZ(i, n.position.x, n.position.y, n.position.z));
      pos.needsUpdate = true;
      link.material.opacity = g * a2 * (1 - c);
      const seg = (Math.max(0, T - 7.5) * 0.7) % 1 * (nodes.length - 1), k = Math.floor(seg);
      tmp.lerpVectors(nodes[k].position, nodes[Math.min(k + 1, nodes.length - 1)].position, seg - k);
      pulse.position.copy(tmp);
      pulse.material.opacity = g * ss(7.5, 8.5, T) * (1 - c);

      // motion: slow turntable, camera drops from above as the sheet opens
      world.rotation.y = -0.55 + T * 0.2;
      if (!reduced) wheels.forEach((wh) => { wh.rotation.z -= 0.05 * s; });
      cx += (mouse.x * 0.8 - cx) * 0.05; cy += (mouse.y * 0.4 - cy) * 0.05;
      const kc = ss(0, 5, T);
      const dist = aspect < 1 ? 11 / aspect * 0.7 : 9.5;
      camera.position.set(cx * 2, 3.2 + 2.8 * (1 - kc) - cy, dist);
      camera.lookAt(0, 0.9 * kc, 0);
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); io.disconnect();
      window.removeEventListener("pointermove", onMove);
      scene.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose?.(); o.material?.dispose?.(); });
      paperTex.dispose();
      renderer.dispose(); renderer.domElement.remove();
    };
  }, [sheetTitle]);

  return (
    <section className="bpc" style={{ height }} aria-label={title}>
      <style>{CSS}</style>
      <div className="bpc-canvas" ref={hostRef} aria-hidden="true" />
      <div className="bpc-copy">
        <h2>{title}</h2>
        <p>{subtitle}</p>
         <motion.button
           onClick={() => {
                const aboutSection = document.getElementById("about");
                if (aboutSection) {
                    aboutSection.scrollIntoView({ behavior: "smooth" });
                }
          }}
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          className="mt-3 mb-10 text-base sm:text-xl px-8 sm:px-12 py-3 sm:py-4 bg-white text-cyan-900 font-semibold rounded-lg shadow-md hover:bg-gradient-to-r from-blue-500 to-cyan-500 transition duration-300"
        >
          Learn More
        </motion.button>


      </div>
      {failed && <p className="bpc-fail">3D preview needs WebGL, which this browser has turned off.</p>}
      <div className="bpc-prog" aria-hidden="true"><i ref={progRef} /></div>
    </section>
  ); 
}

const CSS = `
.bpc{--bg:#070b10;--line:#1f3140;--trace:#4fd1e8;--hot:#ffb454;--text:#d8e6f0;--dim:#6f8799;position:relative;width:100%;overflow:hidden;
  background:radial-gradient(ellipse at 60% 40%,#0d1b27 0%,var(--bg) 70%);color:var(--text);font-family:'JetBrains Mono',ui-monospace,Menlo,Consolas,monospace}
.bpc *{box-sizing:border-box}
.bpc-canvas{position:absolute;inset:0}
.bpc-canvas canvas{display:block;width:100%;height:100%}
.bpc-copy{position:absolute;top:clamp(20px,4vw,48px);left:clamp(16px,4vw,56px);max-width:34ch;pointer-events:none}
.bpc-copy button{pointer-events:auto;cursor:pointer}
.bpc-copy h2{margin:0 0 10px;font-size:clamp(26px,4vw,44px);line-height:1.1;letter-spacing:-.02em}
.bpc-copy p{margin:0;font-size:14px;line-height:1.6;color:var(--dim)}
.bpc-prog{position:absolute;left:0;right:0;bottom:0;height:3px;background:var(--line)}
.bpc-prog i{display:block;height:100%;background:var(--trace);transform-origin:left;transform:scaleX(0)}
.bpc-fail{position:absolute;inset:0;display:grid;place-items:center;margin:0;color:var(--dim);font-size:14px}

`;
