#!/bin/bash
# Refaz web/tres.js: só as partes da three.js (MIT, https://github.com/mrdoob/three.js) que a entrada usa. Precisa do esbuild.
#   bash ferramentas/tres.sh caminho/para/three.js
set -e
echo 'export { WebGLRenderer, Scene, PerspectiveCamera, Mesh, Points, LineSegments, SphereGeometry, BufferGeometry, InstancedBufferGeometry, BufferAttribute, InstancedBufferAttribute, ShaderMaterial, LineBasicMaterial, TextureLoader, Vector3, AdditiveBlending, CustomBlending, MaxEquation, OneFactor, BackSide, LinearFilter, LinearMipmapLinearFilter } from "three";' > /tmp/tres-entrada.js
esbuild /tmp/tres-entrada.js --bundle --minify --format=iife --global-name=TRES --target=es2020 --alias:three="$1/build/three.module.js" --legal-comments=none --outfile=/tmp/tres-saida.js --log-level=error
{ echo '/* three.js, https://github.com/mrdoob/three.js, licença MIT, (c) 2010-2026 three.js authors. Só as partes usadas pela entrada: ver ferramentas/tres.sh */'; cat /tmp/tres-saida.js; } > web/tres.js
