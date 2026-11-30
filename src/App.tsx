import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from '@/components/layout/ProtectedRoute';
import { AuthProvider } from '@/context/AuthContext';
import { SiteProvider } from '@/context/SiteContext';
import { AdminUsers } from '@/pages/AdminUsers';
import { AuditTrail } from '@/pages/AuditTrail';
import { ChangePassword } from '@/pages/ChangePassword';
import { BaselineSurveys } from '@/pages/BaselineSurveys';
import { Dashboard } from '@/pages/Dashboard';
import { DataLoop } from '@/pages/DataLoop';
import { Feasibility } from '@/pages/Feasibility';
import { Landing } from '@/pages/Landing';
import { Login } from '@/pages/Login';
import { Monitoring } from '@/pages/Monitoring';
import { Register } from '@/pages/Register';
import { RegulatoryPathway } from '@/pages/RegulatoryPathway';
import { Settings } from '@/pages/Settings';
import { Reports } from '@/pages/Reports';
import { SiteRecords } from '@/pages/SiteRecords';
import { SurveySchedule } from '@/pages/SurveySchedule';

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <SiteProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />

            <Route
              path="/dashboard"
              element={
                <ProtectedRoute>
                  <Dashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/sites"
              element={
                <ProtectedRoute>
                  <SiteRecords />
                </ProtectedRoute>
              }
            />
            <Route
              path="/baseline-surveys"
              element={
                <ProtectedRoute>
                  <BaselineSurveys />
                </ProtectedRoute>
              }
            />
            <Route
              path="/feasibility"
              element={
                <ProtectedRoute>
                  <Feasibility />
                </ProtectedRoute>
              }
            />
            <Route
              path="/regulatory-pathway"
              element={
                <ProtectedRoute>
                  <RegulatoryPathway />
                </ProtectedRoute>
              }
            />
            <Route
              path="/monitoring"
              element={
                <ProtectedRoute>
                  <Monitoring />
                </ProtectedRoute>
              }
            />
            <Route
              path="/survey-schedule"
              element={
                <ProtectedRoute>
                  <SurveySchedule />
                </ProtectedRoute>
              }
            />
            <Route
              path="/data-loop"
              element={
                <ProtectedRoute>
                  <DataLoop />
                </ProtectedRoute>
              }
            />
            <Route
              path="/reports"
              element={
                <ProtectedRoute>
                  <Reports />
                </ProtectedRoute>
              }
            />
            <Route
              path="/audit-trail"
              element={
                <ProtectedRoute>
                  <AuditTrail />
                </ProtectedRoute>
              }
            />

            <Route path="/settings" element={<ProtectedRoute><Settings /></ProtectedRoute>} />
            <Route path="/admin/users" element={<ProtectedRoute><AdminUsers /></ProtectedRoute>} />
            <Route path="/account/password" element={<ProtectedRoute><ChangePassword /></ProtectedRoute>} />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </SiteProvider>
    </AuthProvider>
  );
};

export default App;
