import { createRoot } from 'react-dom/client';
import '@fontsource-variable/schibsted-grotesk'; import './demo/demo.css'; import './tool/tool.css';
import { Demo } from './demo/Demo.tsx'; import { Tool } from './tool/Tool.tsx';
createRoot(document.getElementById('root')!).render(<><Demo /><Tool /></>);
