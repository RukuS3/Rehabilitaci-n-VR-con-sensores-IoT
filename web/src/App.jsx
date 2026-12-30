import React, { useEffect, useState } from 'react';
import {
  Routes,
  Route,
  Navigate,
  useLocation
} from 'react-router-dom';

import { supabase } from './lib/supabase';

import Layout from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Patients from './pages/Patients';
import Exercises from './pages/Exercises';
import Assignments from './pages/Assignments';
import Sessions from './pages/Sessions';
import PatientHome from './pages/PatientHome';
import Users from './pages/Users';
import Rewards from './pages/Rewards';
import PatientHelp from './pages/PatientHelp';

function ProtectedRoute({
  session,
  profile,
  roles,
  children
}) {
  const location = useLocation();

  if (!session) {
    return (
      <Navigate
        to="/login"
        replace
        state={{
          from: location.pathname
        }}
      />
    );
  }

  if (!profile) {
    return (
      <div className="loading-page">
        <span className="loading-mark">
          SRD
        </span>

        <span>
          Cargando perfil…
        </span>
      </div>
    );
  }

  if (
    roles &&
    !roles.includes(profile.role)
  ) {
    return (
      <Navigate
        to="/dashboard"
        replace
      />
    );
  }

  return children;
}

export default function App() {
  const [session, setSession] =
    useState(null);

  const [profile, setProfile] =
    useState(null);

  const [loading, setLoading] =
    useState(true);

  const [profileError, setProfileError] =
    useState('');

  const [retry, setRetry] =
    useState(0);

  /*
    QA BUG-01:
    mensaje que se mostrará cuando una
    cuenta esté desactivada.
  */
  const [
    inactiveAccountMessage,
    setInactiveAccountMessage
  ] = useState('');

  /*
    Escuchar sesión de Supabase.
  */
  useEffect(() => {
    let mounted = true;
    let version = 0;

    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (
          !mounted ||
          version !== 0
        ) {
          return;
        }

        setSession(
          data?.session || null
        );

        if (error) {
          setProfileError(
            error.message
          );
        }

        setLoading(false);
      })
      .catch((error) => {
        if (mounted) {
          setProfileError(
            error.message
          );

          setLoading(false);
        }
      });

    const { data: listener } =
      supabase.auth.onAuthStateChange(
        (_event, nextSession) => {
          if (!mounted) return;

          version += 1;

          setSession(nextSession);
          setLoading(false);
        }
      );

    return () => {
      mounted = false;

      listener.subscription.unsubscribe();
    };
  }, []);

  /*
    Cargar perfil.
  */
  useEffect(() => {
    let current = true;

    setProfile(null);
    setProfileError('');

    if (!session?.user?.id) {
      return undefined;
    }

    async function fetchProfile() {
      try {
        const {
          data,
          error
        } = await supabase
          .from('profiles')
          .select('*')
          .eq(
            'id',
            session.user.id
          )
          .single();

        if (error) {
          throw error;
        }

        if (!current) {
          return;
        }

        /*
          QA BUG-01:
          si el usuario está desactivado,
          mostramos una explicación antes
          de dejarlo nuevamente en Login.
        */
        if (!data?.active) {
          setInactiveAccountMessage(
            'Tu cuenta está desactivada. Contacta al administrador de SRD para solicitar su reactivación.'
          );

          const {
            error: signOutError
          } =
            await supabase.auth.signOut();

          if (signOutError) {
            throw signOutError;
          }

          setProfile(null);

          return;
        }

        /*
          Si puede ingresar correctamente,
          limpiamos cualquier aviso anterior.
        */
        setInactiveAccountMessage('');

        setProfile(data);
      } catch (error) {
        if (current) {
          setProfileError(
            error.message ||
              'No se pudo cargar el perfil.'
          );
        }
      }
    }

    void fetchProfile();

    return () => {
      current = false;
    };
  }, [
    session?.user?.id,
    retry
  ]);

  if (profileError) {
    return (
      <div
        className="loading-page"
        role="alert"
      >
        <p>{profileError}</p>

        <button
          onClick={() =>
            setRetry(
              (current) =>
                current + 1
            )
          }
        >
          Reintentar perfil
        </button>

        <button
          onClick={async () => {
            const { error } =
              await supabase.auth.signOut();

            if (error) {
              setProfileError(
                error.message
              );
            } else {
              setProfileError('');
            }
          }}
        >
          Cerrar sesión
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="loading-page">
        <span className="loading-mark">
          SRD
        </span>

        <span>
          Cargando plataforma…
        </span>
      </div>
    );
  }

  return (
    <Routes>
      <Route
        path="/login"
        element={
          session ? (
            <Navigate
              to="/dashboard"
              replace
            />
          ) : (
            <Login
              externalMessage={
                inactiveAccountMessage
              }
            />
          )
        }
      />

      <Route
        element={
          <ProtectedRoute
            session={session}
            profile={profile}
          >
            <Layout
              key={profile?.id}
              profile={profile}
            />
          </ProtectedRoute>
        }
      >
        <Route
          path="/dashboard"
          element={
            <Dashboard
              profile={profile}
            />
          }
        />

        <Route
          path="/patients"
          element={
            <ProtectedRoute
              session={session}
              profile={profile}
              roles={[
                'admin',
                'kinesiologo'
              ]}
            >
              <Patients
                profile={profile}
              />
            </ProtectedRoute>
          }
        />

        <Route
          path="/exercises"
          element={
            <ProtectedRoute
              session={session}
              profile={profile}
              roles={[
                'admin',
                'kinesiologo'
              ]}
            >
              <Exercises
                profile={profile}
              />
            </ProtectedRoute>
          }
        />

        <Route
          path="/assignments"
          element={
            <ProtectedRoute
              session={session}
              profile={profile}
              roles={[
                'admin',
                'kinesiologo'
              ]}
            >
              <Assignments
                profile={profile}
              />
            </ProtectedRoute>
          }
        />

        <Route
          path="/sessions"
          element={
            <ProtectedRoute
              session={session}
              profile={profile}
              roles={[
                'admin',
                'kinesiologo',
                'paciente'
              ]}
            >
              <Sessions
                profile={profile}
              />
            </ProtectedRoute>
          }
        />

        <Route
          path="/users"
          element={
            <ProtectedRoute
              session={session}
              profile={profile}
              roles={[
                'admin'
              ]}
            >
              <Users
                profile={profile}
              />
            </ProtectedRoute>
          }
        />

        <Route
          path="/my-care"
          element={
            <ProtectedRoute
              session={session}
              profile={profile}
              roles={[
                'paciente'
              ]}
            >
              <PatientHome
                key={profile?.id}
                profile={profile}
              />
            </ProtectedRoute>
          }
        />

        <Route
          path="/rewards"
          element={
            <ProtectedRoute
              session={session}
              profile={profile}
              roles={[
                'paciente'
              ]}
            >
              <Rewards
                profile={profile}
              />
            </ProtectedRoute>
          }
        />

        <Route
          path="/help"
          element={
            <ProtectedRoute
              session={session}
              profile={profile}
              roles={[
                'paciente'
              ]}
            >
              <PatientHelp
                profile={profile}
              />
            </ProtectedRoute>
          }
        />
      </Route>

      <Route
        path="*"
        element={
          <Navigate
            to={
              session
                ? '/dashboard'
                : '/login'
            }
            replace
          />
        }
      />
    </Routes>
  );
}