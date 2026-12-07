// src/routes/api/login/+server.ts
import { json } from '@sveltejs/kit';
import { isLocalMode } from '$lib/server/local-db';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals, cookies, fetch }) => {
  const { email, password } = await request.json();

  if (!email || !password) {
    return json({ error: 'Email y contraseña son requeridos' }, { status: 400 });
  }

  let isOfflineFallback = isLocalMode();
  let localProfile: any = null;

  if (!isOfflineFallback) {
    try {
      // ── 1. Intento Online (Supabase Cloud) ──
      const { data: authData, error: authError } = await locals.supabase.auth.signInWithPassword({
        email,
        password
      });

      if (authError) {
        if (authError.message?.includes('fetch failed') || authError.message?.includes('Failed to fetch')) {
          throw new Error('OFFLINE');
        }

        console.error('[LOGIN ONLINE] Error:', authError.message);
        const errorMap: Record<string, string> = {
          'Invalid login credentials': 'El correo o la contraseña son incorrectos.',
          'Email not confirmed': 'Debes confirmar tu correo electrónico.',
          'Too many requests': 'Demasiados intentos. Espera unos minutos.'
        };
        const friendlyMsg =
          errorMap[authError.message] ??
          Object.entries(errorMap).find(([k]) => authError.message.includes(k))?.[1] ??
          'Error al iniciar sesión. Verifica tus credenciales.';

        return json({ error: friendlyMsg }, { status: 401 });
      }

      if (!authData.user) {
        return json({ error: 'No se pudo obtener la sesión en linea' }, { status: 500 });
      }

      const { getSupabaseAdmin } = await import('$lib/server/supabase');
      const supabaseAdmin = getSupabaseAdmin(fetch);
      const { data: profiles, error: profileError } = await supabaseAdmin
        .from('profiles')
        .select('id, active, full_name')
        .eq('id', authData.user.id);

      if (profileError || !profiles || profiles.length === 0) {
        const hasKey = !!supabaseAdmin;
        const uidInfo = authData.user.id.substring(0, 5);
        const errMsg =
          profileError?.message || (profiles?.length === 0 ? 'Perfil no encontrado en DB' : 'Error desconocido');

        console.error(`[LOGIN ONLINE] Error validando perfil (UID: ${authData.user.id}, Key: ${hasKey}):`, errMsg);
        await locals.supabase.auth.signOut();

        return json(
          {
            error: `No se encontró tu perfil de usuario [id:${uidInfo}]. Contacta al administrador. (${errMsg})`
          },
          { status: 403 }
        );
      }

      if (profiles.length > 1) {
        console.error(
          `[LOGIN ONLINE] ¡AVISO! Se detectaron ${profiles.length} perfiles para el ID ${authData.user.id}. Continuando con el primero.`
        );
      }

      const profile = profiles[0];
      if (!profile.active) {
        await locals.supabase.auth.signOut();
        return json({ error: 'Tu cuenta ha sido desactivada. Contacta al administrador.' }, { status: 403 });
      }

      cookies.delete('sync2k_local_session', { path: '/' });
      return json({ success: true, full_name: profile.full_name, mode: 'online' });
    } catch (err: any) {
      if (err.message !== 'OFFLINE' && !err.message?.includes('fetch failed') && !err.message?.includes('ETIMEDOUT')) {
        console.error('[LOGIN] Error crítico inmanejable:', err);
        return json({ error: 'Fallo catastrófico al contactar servidor de autenticación.' }, { status: 500 });
      }
      isOfflineFallback = true;
    }
  }

  // ── 2. Modo Local / Fallback Offline (PostgreSQL Local) ──
  if (isOfflineFallback) {
    try {
      const { queryLocalDb } = await import('$lib/server/local-db');
      const bcrypt = (await import('bcryptjs')).default;

      const res = await queryLocalDb(
        'SELECT id, full_name, email, password_hash, active FROM profiles WHERE LOWER(email) = LOWER($1) LIMIT 1',
        [String(email).trim()]
      );

      if (res.rows.length === 0) {
        return json({ error: 'Credenciales inválidas (Modo Local).' }, { status: 401 });
      }

      localProfile = res.rows[0];
      if (!localProfile.password_hash) {
        return json(
          {
            error:
              'Este usuario no tiene contraseña local asignada. Asígnala desde el portal SuperAdmin (Usuarios → Asignar Clave).'
          },
          { status: 401 }
        );
      }

      const isValid = await bcrypt.compare(password, localProfile.password_hash);
      if (!isValid) {
        return json({ error: 'Credenciales inválidas (Modo Local).' }, { status: 401 });
      }

      if (!localProfile.active) {
        return json({ error: 'Tu cuenta ha sido desactivada. (Modo Local)' }, { status: 403 });
      }

      const { SignJWT } = await import('jose');
      const { env } = await import('$env/dynamic/private');
      const secretRaw = env.LOCAL_JWT_SECRET || 'secret_fallback';
      const secret = new TextEncoder().encode(secretRaw);
      const companyCode =
        locals.tenant?.companyCode || env.COMPANY_CODE?.trim().toLowerCase() || null;

      const token = await new SignJWT({
        sub: String(localProfile.id),
        email: localProfile.email,
        ...(companyCode ? { company_code: companyCode } : {})
      })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuedAt()
        .setExpirationTime('30d')
        .sign(secret);

      const isHttps = new URL(request.url).protocol === 'https:';

      cookies.set('sync2k_local_session', token, {
        path: '/',
        httpOnly: true,
        secure: isHttps,
        sameSite: 'lax',
        maxAge: 60 * 60 * 24 * 30
      });

      return json({ success: true, full_name: localProfile.full_name, mode: 'local' });
    } catch (localErr: any) {
      console.error('[LOGIN LOCAL] Error:', localErr);
      return json({ error: 'El servidor PostgreSQL local no responde.' }, { status: 500 });
    }
  }

  return json({ error: 'Estado inesperado' }, { status: 500 });
};
