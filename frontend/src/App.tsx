import { Box, Title } from '@mantine/core';
import { Canvas, useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import type { Mesh } from 'three';

function SpinningCube() {
  const ref = useRef<Mesh>(null);
  useFrame((_, delta) => {
    if (ref.current) {
      ref.current.rotation.x += delta * 0.5;
      ref.current.rotation.y += delta * 0.8;
    }
  });
  return (
    <mesh ref={ref}>
      <boxGeometry args={[2, 2, 2]} />
      <meshStandardMaterial color="#22b8cf" />
    </mesh>
  );
}

export default function App() {
  return (
    <Box pos="fixed" inset={0} bg="dark.8">
      <Canvas camera={{ position: [4, 3, 5], fov: 50 }}>
        <ambientLight intensity={0.4} />
        <directionalLight position={[5, 8, 5]} intensity={1.5} />
        <SpinningCube />
      </Canvas>
      <Title order={2} pos="absolute" top={16} left={24} style={{ pointerEvents: 'none' }}>
        Диспетчерская
      </Title>
    </Box>
  );
}
