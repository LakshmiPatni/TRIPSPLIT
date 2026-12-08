export default function WorkspaceLoading() {
  return (
    <div className="container" style={{ paddingTop: 28, paddingBottom: 48 }}>
      <div className="stack" style={{ gap: 16 }}>
        <div className="skeleton" style={{ height: 68, borderRadius: 14 }} />
        <div className="skeleton" style={{ height: 48, borderRadius: 12 }} />
        <div className="skeleton" style={{ height: 240, borderRadius: 16 }} />
        <div className="skeleton" style={{ height: 180, borderRadius: 16 }} />
      </div>
    </div>
  );
}
