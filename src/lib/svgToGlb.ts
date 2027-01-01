/**
 * svgToGlb.ts — zero-VRAM client-side extrusion from any Vector Studio SVG
 * into a standard binary glTF 2.0 (.glb) mesh ready for Forge 3D, Lab 3D,
 * Godot, or Blender (Lot 6).
 */

export interface ExtrudeGlbOptions {
  /** Extrusion depth as a fraction of the normalized 2m longest side (default 0.14). */
  depthRatio?: number;
  /** Whether to add a subtle chamfered bevel to edges (default true). */
  bevel?: boolean;
}

export interface ExtrudeGlbResult {
  glb: ArrayBuffer;
  meshes: number;
}

/**
 * Converts an SVG string into a normalized, Y-up, centered binary `.glb` buffer.
 * Uses dynamic imports so Three.js is only loaded when the user exports 3D.
 */
export async function extrudeSvgToGlb(
  svgMarkup: string,
  options: ExtrudeGlbOptions = {},
): Promise<ExtrudeGlbResult> {
  const trimmed = svgMarkup.trim();
  if (!trimmed || !trimmed.includes('<svg')) {
    throw new Error('SVG_EMPTY');
  }

  const [THREE, { SVGLoader }, { GLTFExporter }] = await Promise.all([
    import('three'),
    import('three/examples/jsm/loaders/SVGLoader.js'),
    import('three/examples/jsm/exporters/GLTFExporter.js'),
  ]);

  const loader = new SVGLoader();
  const parsed = loader.parse(trimmed);
  if (!parsed.paths.length) {
    throw new Error('SVG_NO_SHAPES');
  }

  const root = new THREE.Group();
  root.name = 'VectorStudioExtrusion';

  const geometries: Array<{ dispose(): void }> = [];
  const materials: Array<{ dispose(): void }> = [];

  // First pass: collect shapes and measure raw SVG bounds so depth scales cleanly.
  const entries: Array<{ shapes: ReturnType<typeof SVGLoader.createShapes>; color: string; opacity: number }> = [];
  const rawBox = new THREE.Box2();

  for (const path of parsed.paths) {
    const style = path.userData?.style as Record<string, string> | undefined;
    const fill = style?.fill;
    if (fill === 'none') continue;
    const shapes = SVGLoader.createShapes(path);
    if (!shapes.length) continue;
    const opacityRaw = Number(style?.fillOpacity ?? style?.opacity ?? 1);
    const opacity = Number.isFinite(opacityRaw) ? Math.max(0.05, Math.min(1, opacityRaw)) : 1;
    const color = fill && fill !== 'currentColor' ? fill : '#d8d8d8';
    for (const shape of shapes) {
      for (const pt of shape.getPoints(8)) {
        rawBox.expandByPoint(pt);
      }
    }
    entries.push({ shapes, color, opacity });
  }

  if (!entries.length || rawBox.isEmpty()) {
    throw new Error('SVG_NO_SHAPES');
  }

  const rawSize = new THREE.Vector2();
  rawBox.getSize(rawSize);
  const maxSpan = Math.max(rawSize.x, rawSize.y, 1);
  const depthRatio = options.depthRatio ?? 0.14;
  const rawDepth = maxSpan * Math.max(0.02, Math.min(0.8, depthRatio));
  const bevelEnabled = options.bevel !== false;
  const bevelSize = bevelEnabled ? rawDepth * 0.06 : 0;
  const bevelThickness = bevelEnabled ? rawDepth * 0.08 : 0;
  const layerStep = rawDepth * 0.015;

  const content = new THREE.Group();
  let meshCount = 0;

  try {
    entries.forEach((entry, idx) => {
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(entry.color),
        roughness: 0.45,
        metalness: 0.1,
        transparent: entry.opacity < 0.99,
        opacity: entry.opacity,
        side: THREE.DoubleSide,
      });
      materials.push(mat);

      for (const shape of entry.shapes) {
        const geo = new THREE.ExtrudeGeometry(shape, {
          depth: rawDepth,
          bevelEnabled,
          bevelThickness,
          bevelSize,
          bevelSegments: 2,
          curveSegments: 12,
        });
        // Tiny Z-offset per SVG path prevents Z-fighting on overlapping flat shapes.
        geo.translate(0, 0, idx * layerStep);
        geometries.push(geo);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.name = `Shape_${meshCount}`;
        content.add(mesh);
        meshCount += 1;
      }
    });

    if (meshCount === 0) {
      throw new Error('SVG_NO_SHAPES');
    }

    // Flip Y (SVG is Y-down, glTF/Three.js is Y-up), normalize to 2.0m max span, and center at origin.
    const scale = 2.0 / maxSpan;
    content.scale.set(scale, -scale, scale);
    content.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(content);
    const center = new THREE.Vector3();
    box.getCenter(center);
    content.position.sub(center);
    root.add(content);
    root.updateMatrixWorld(true);

    const exporter = new GLTFExporter();
    const exported = await exporter.parseAsync(root, { binary: true });
    if (!(exported instanceof ArrayBuffer) || exported.byteLength < 12) {
      throw new Error('GLB_EXPORT_FAILED');
    }
    const magic = new DataView(exported).getUint32(0, true);
    if (magic !== 0x46546c67) {
      throw new Error('GLB_INVALID_HEADER');
    }
    return { glb: exported, meshes: meshCount };
  } finally {
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
  }
}
