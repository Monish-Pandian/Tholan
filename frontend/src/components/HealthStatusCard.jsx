function getBadgeVariant(status) {
  if (status === 'ok' || status === 'up' || status === 'connected') {
    return 'success';
  }
  if (status === 'degraded' || status === 'connecting' || status === 'disconnecting') {
    return 'warning';
  }
  return 'danger';
}

/**
 * Displays sanitized backend application, server, and dual-MongoDB status.
 */
export function HealthStatusCard({ health, loading, error, onRefresh }) {
  return (
    <div className="card shadow-sm">
      <div className="card-header d-flex justify-content-between align-items-center bg-white">
        <span className="fw-semibold">System Health Status</span>
        <button
          type="button"
          className="btn btn-outline-primary btn-sm"
          onClick={onRefresh}
          disabled={loading}
        >
          {loading ? 'Checking...' : 'Refresh'}
        </button>
      </div>
      <div className="card-body">
        {loading && !health && (
          <div className="d-flex align-items-center gap-2 text-secondary">
            <div className="spinner-border spinner-border-sm" role="status" aria-hidden="true" />
            <span>Checking Express API and MongoDB connections...</span>
          </div>
        )}

        {error && (
          <div className="alert alert-danger mb-0" role="alert">
            <strong>Backend unreachable:</strong> {error}
          </div>
        )}

        {health && (
          <ul className="list-group list-group-flush">
            <li className="list-group-item d-flex justify-content-between align-items-center px-0">
              <span>Application Status</span>
              <span className={`badge text-bg-${getBadgeVariant(health.application?.status)}`}>
                {health.application?.status || 'unknown'}
              </span>
            </li>
            <li className="list-group-item d-flex justify-content-between align-items-center px-0">
              <span>Express Server</span>
              <span className={`badge text-bg-${getBadgeVariant(health.server?.status)}`}>
                {health.server?.status || 'unknown'}
              </span>
            </li>
            <li className="list-group-item d-flex justify-content-between align-items-center px-0">
              <span>Operational DB (tholan_operational)</span>
              <span className={`badge text-bg-${getBadgeVariant(health.databases?.operational)}`}>
                {health.databases?.operational || 'unknown'}
              </span>
            </li>
            <li className="list-group-item d-flex justify-content-between align-items-center px-0">
              <span>Analytical DB (janaswara_analytical)</span>
              <span className={`badge text-bg-${getBadgeVariant(health.databases?.analytical)}`}>
                {health.databases?.analytical || 'unknown'}
              </span>
            </li>
          </ul>
        )}
      </div>
      {health?.application?.timestamp && (
        <div className="card-footer bg-white text-muted small">
          Last checked: {new Date(health.application.timestamp).toLocaleString()}
        </div>
      )}
    </div>
  );
}
