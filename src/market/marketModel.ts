import * as THREE from 'three';

export async function loadMarketModel(url: string, signal: AbortSignal) {
  const [response, { GLTFLoader }] = await Promise.all([
    fetch(url, { signal }),
    import('three/addons/loaders/GLTFLoader.js'),
  ]);
  if (!response.ok) throw new Error(`Model request failed (${response.status})`);
  const loader = new GLTFLoader().register(parser => {
    // Embedded images use the mall's permitted blob image URLs.
    parser.textureLoader = new THREE.TextureLoader();
    return { name: 'market-embedded-images' };
  });
  return loader.parseAsync(await response.arrayBuffer(), '');
}

export function disposeMarketModel(model: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const skeletons = new Set<THREE.Skeleton>();
  model.traverse(node => {
    if (node instanceof THREE.SkinnedMesh) skeletons.add(node.skeleton);
    if (!(node instanceof THREE.Mesh)) return;
    geometries.add(node.geometry);
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) materials.add(material);
  });
  geometries.forEach(geometry => geometry.dispose());
  const textures = new Set<THREE.Texture>();
  materials.forEach(material => {
    for (const value of Object.values(material)) {
      if (value instanceof THREE.Texture) textures.add(value);
    }
    material.dispose();
  });
  textures.forEach(texture => texture.dispose());
  skeletons.forEach(skeleton => skeleton.dispose());
}
