import mark from "../design/fusely-icon.svg";

export function LogoMark({ size = 22 }: { size?: number }) {
  return <img className="logo-mark" src={mark} width={size} height={size} alt="" draggable={false} />;
}

export function BrandTile({ size = 28 }: { size?: number }) {
  return (
    <span className="brand-tile" style={{ width: size, height: size, borderRadius: size * 0.29 }}>
      <LogoMark size={Math.round(size * 0.83)} />
    </span>
  );
}
