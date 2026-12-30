import { createRoot } from 'react-dom/client';
import '../index.css';
import HostApp from './HostApp.tsx';

createRoot(document.getElementById('host-root')!).render(<HostApp />);
