import { HealthStatusCard } from '../components/HealthStatusCard.jsx';
import { useHealthStatus } from '../hooks/useHealthStatus.js';

export function LandingPage() {
  const { health, loading, error, refresh } = useHealthStatus();

  return (
    <main className="container py-5">
      <div className="row justify-content-center">
        <div className="col-lg-8">
          <div className="mb-4">
            <span className="badge text-bg-primary mb-2">Phase 1 Foundation</span>
            <h1 className="display-5 fw-bold mb-2">THOLAN</h1>
            <p className="lead text-secondary mb-0">
              AI-Powered Citizen Assistance and Public Policy Innovation Platform
            </p>
          </div>

          <div className="row g-3 mb-4">
            <div className="col-md-6">
              <div className="card h-100 border-0 shadow-sm">
                <div className="card-body">
                  <h2 className="h6 fw-bold">THOLAN — Citizen Assistance</h2>
                  <p className="card-text small text-secondary mb-0">
                    Bilingual scheme discovery, deterministic eligibility evaluation, and
                    component-level residual-need guidance.
                  </p>
                </div>
              </div>
            </div>
            <div className="col-md-6">
              <div className="card h-100 border-0 shadow-sm">
                <div className="card-body">
                  <h2 className="h6 fw-bold">JANASWARA — Collective Intelligence</h2>
                  <p className="card-text small text-secondary mb-0">
                    Consent-gated, privacy-preserving policy insights built on isolated
                    analytical records.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <HealthStatusCard
            health={health}
            loading={loading}
            error={error}
            onRefresh={refresh}
          />
        </div>
      </div>
    </main>
  );
}
