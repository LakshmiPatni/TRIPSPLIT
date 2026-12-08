export default function LobbyLoading() {
  return (
    <div className="container" style={{ paddingTop: 32, paddingBottom: 48 }}>
      <div className="stack" style={{ gap: 18 }}>
        <div className="skeleton" style={{ height: 150, borderRadius: 16 }} />
        <div className="grid-2">
          <div className="skeleton" style={{ height: 260, borderRadius: 16 }} />
          <div className="skeleton" style={{ height: 260, borderRadius: 16 }} />
        </div>
      </div>
    </div>
  );
}
