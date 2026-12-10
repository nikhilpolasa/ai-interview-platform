import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthPage, AuthProvider, Protected, Recovery } from './auth';
import { NavigationFocus } from './components';
import { Dashboard, Setup, Shell } from './views';
import { AccountPage } from './AppShell';
import { Room } from './Room';
import { PreparationLibrary, DocumentReview } from './Preparation';
import './style.css';
import './design.css';

createRoot(document.getElementById('root')!).render(<BrowserRouter><AuthProvider><NavigationFocus/><Routes><Route path="/login" element={<AuthPage mode="login"/>}/><Route path="/register" element={<AuthPage mode="register"/>}/><Route path="/recover" element={<Recovery/>}/><Route element={<Protected><Shell/></Protected>}><Route path="/preparation" element={<PreparationLibrary/>}/><Route path="/preparation/:id" element={<DocumentReview/>}/><Route path="/dashboard" element={<Dashboard/>}/><Route path="/my-interviews" element={<Dashboard key="interviews" view="interviews"/>}/><Route path="/progress" element={<Dashboard key="progress" view="progress"/>}/><Route path="/account" element={<AccountPage/>}/><Route path="/practice/new" element={<Setup/>}/></Route><Route path="/interview/:id" element={<Protected><Room/></Protected>}/><Route path="*" element={<Navigate to="/dashboard" replace/>}/></Routes></AuthProvider></BrowserRouter>);
