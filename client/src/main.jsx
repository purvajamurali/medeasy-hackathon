import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
// Fonts are self-hosted (no CDN: works offline and under the app's CSP).
import '@fontsource-variable/lexend';
import '@fontsource-variable/source-sans-3';
import '@fontsource-variable/noto-sans-devanagari';
import '@fontsource-variable/noto-sans-tamil';
import './design/tokens.css';
import './design/kit.css';
import { AuthProvider, HOME, RequireRole, useAuth } from './auth';
import { ToastProvider } from './components/ui';
import Layout from './components/Layout';
import Login from './pages/Login';

import FollowUp from './pages/staff/FollowUp';
import FrontDesk from './pages/staff/FrontDesk';
import StaffPatient from './pages/staff/StaffPatient';
import RegistrationHistory from './pages/staff/RegistrationHistory';

import DoctorHome from './pages/doctor/DoctorHome';
import DoctorPatient from './pages/doctor/DoctorPatient';
import Prescribe from './pages/doctor/Prescribe';
import DoctorPrescription from './pages/doctor/DoctorPrescription';

import PharmacyQueue from './pages/pharmacist/PharmacyQueue';
import PharmacyPrescription from './pages/pharmacist/PharmacyPrescription';
import Inventory from './pages/pharmacist/Inventory';

import PatientHome from './pages/patient/PatientHome';

function Home() {
  const { user, loading } = useAuth();
  if (loading) return null;
  return <Navigate to={user ? HOME[user.role] : '/login'} replace />;
}

function Forbidden() {
  const { user } = useAuth();
  return (
    <div className="main narrow" style={{ paddingTop: '4rem', textAlign: 'center' }}>
      <h1>This page is for another role</h1>
      <p className="muted">Your account can’t open it. Pages are role-based to protect patient privacy, and every visit is logged.</p>
      <Link className="btn primary" to={user ? HOME[user.role] : '/login'}>
        Go to my home page
      </Link>
    </div>
  );
}

function NotFound() {
  return (
    <div className="main narrow" style={{ paddingTop: '4rem', textAlign: 'center' }}>
      <h1>We couldn’t find that page</h1>
      <p className="muted">The link may be old or mistyped.</p>
      <Link className="btn primary" to="/">Back to MedEasy</Link>
    </div>
  );
}

const guard = (role, el) => <RequireRole role={role}>{el}</RequireRole>;

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/login" element={<Login />} />
            <Route path="/forbidden" element={<Forbidden />} />

            <Route path="/staff" element={guard('staff', <Layout />)}>
              <Route index element={<FrontDesk />} />
              <Route path="followup" element={<FollowUp />} />
              <Route path="patients" element={<Navigate to="/staff" replace />} />
              <Route path="patients/:id" element={<StaffPatient />} />
              <Route path="register" element={<Navigate to="/staff" replace />} />
              <Route path="history" element={<RegistrationHistory />} />
            </Route>

            <Route path="/doctor" element={guard('doctor', <Layout />)}>
              <Route index element={<DoctorHome />} />
              <Route path="patients" element={<Navigate to="/doctor" replace />} />
              <Route path="patients/:id" element={<DoctorPatient />} />
              <Route path="prescribe/:patientId" element={<Prescribe />} />
              <Route path="prescriptions/:id" element={<DoctorPrescription />} />
            </Route>

            <Route path="/pharmacist" element={guard('pharmacist', <Layout />)}>
              <Route index element={<PharmacyQueue />} />
              <Route path="prescriptions/:id" element={<PharmacyPrescription />} />
              <Route path="inventory" element={<Inventory />} />
            </Route>

            <Route path="/patient/*" element={guard('patient', <PatientHome />)} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
