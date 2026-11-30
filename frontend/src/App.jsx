import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import AppRoutes from './routes/AppRoutes';
import ErrorBoundary from './components/ErrorBoundary';
import SlowServerNotice from './components/SlowServerNotice';

function App() {
    return (
        <BrowserRouter>
            <AuthProvider>
                {/* #315: a page that fails while it renders shows an error
                    screen instead of a blank page */}
                <ErrorBoundary>
                    <AppRoutes />
                </ErrorBoundary>
                {/* #385: outside the routes, so every page shows it */}
                <SlowServerNotice />
            </AuthProvider>
        </BrowserRouter>
    );
}

export default App;
