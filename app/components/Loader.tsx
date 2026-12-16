'use client';

export default function Loader({ size = 40 }: { size?: number }) {
  return (
    <img
      src="/loading.png"
      alt="Loading"
      className="loader-img inline-block"
      style={{ height: size, width: 'auto', objectFit: 'contain' }}
    />
  );
}
