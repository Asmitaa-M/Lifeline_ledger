import { Routes, Route, Navigate } from 'react-router-dom'
import Layout, { RoleGate, homeFor } from './components/Layout.jsx'
import { useApp } from './components/AppContext.jsx'
import Landing from './pages/Landing.jsx'
import Login from './pages/Login.jsx'
import AdminDashboard from './pages/AdminDashboard.jsx'
import VolunteerDashboard from './pages/VolunteerDashboard.jsx'
import AuditorDashboard from './pages/AuditorDashboard.jsx'
import Register from './pages/Register.jsx'
import Households from './pages/Households.jsx'
import Vouchers from './pages/Vouchers.jsx'
import Scanner from './pages/Scanner.jsx'
import OfflineLedger from './pages/OfflineLedger.jsx'
import Stock from './pages/Stock.jsx'
import Allocation from './pages/Allocation.jsx'
import Camps from './pages/Camps.jsx'
import Conflicts from './pages/Conflicts.jsx'
import Audit from './pages/Audit.jsx'
import Keys from './pages/Keys.jsx'
import Receipt from './pages/Receipt.jsx'
import Transparency from './pages/Transparency.jsx'

const ALL = ['admin', 'coordinator', 'volunteer']
const G = (roles, el) => <RoleGate roles={roles}>{el}</RoleGate>

export default function App() {
  const { user } = useApp()
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={user ? <Navigate to={homeFor(user.role)} replace /> : <Login />} />
      <Route path="/receipt/:eventId" element={<Receipt />} />
      <Route path="/transparency" element={<Transparency />} />
      <Route element={<Layout />}>
        <Route path="/admin" element={G(['admin', 'coordinator'], <AdminDashboard />)} />
        <Route path="/volunteer" element={G(['volunteer'], <VolunteerDashboard />)} />
        <Route path="/auditor" element={G(['auditor', 'admin'], <AuditorDashboard />)} />
        <Route path="/register" element={G(ALL, <Register />)} />
        <Route path="/households" element={G(ALL, <Households />)} />
        <Route path="/vouchers" element={G(ALL, <Vouchers />)} />
        <Route path="/scan" element={G(ALL, <Scanner />)} />
        <Route path="/redeem" element={G(ALL, <OfflineLedger />)} />
        <Route path="/stock" element={G(['admin', 'coordinator', 'volunteer'], <Stock />)} />
        <Route path="/allocation" element={G(['admin', 'coordinator'], <Allocation />)} />
        <Route path="/camps" element={G(['admin', 'coordinator'], <Camps />)} />
        <Route path="/conflicts" element={G(['admin', 'coordinator'], <Conflicts />)} />
        <Route path="/audit" element={G(['admin', 'auditor'], <Audit />)} />
        <Route path="/keys" element={G(['admin', 'coordinator'], <Keys />)} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
