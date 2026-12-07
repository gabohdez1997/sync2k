# Despliegue Local Multi-Tenant en Ubuntu Server + Cloudflare Tunnel (Hyper-V G3)

Esta guía deja corriendo en una sola VM **Ubuntu Server 24.04 LTS**:
- `sync2k-postgres` (PostgreSQL 16 con `sync2k_local` + una BD dedicada por empresa).
- `sync2k-app` (servidor Node.js en producción con ERP + Portal SuperAdmin integrado).
- `sync2k-cloudflared` (túnel HTTPS hacia Cloudflare sin abrir puertos `80`/`443` en el router).

---

## 1. Requisitos de la VM en Hyper-V (G3)
- **SO:** Ubuntu Server **24.04 LTS** (64-bit, sin entorno gráfico).
- **CPU / RAM:** 2–4 vCPU, 4–8 GB RAM.
- **Disco:** 60+ GB (dinámico o fijo).
- **Red:** Conmutador externo en LAN de G3 con IP fija (recomendado) y salida a internet.
- **Hyper-V:** Usa VM **Generación 2** (con **Arranque seguro desactivado** o plantilla UEFI compatible con Ubuntu).

---

## 2. Instalar Docker Engine y Docker Compose en Ubuntu 24.04

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git openssl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc

echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker "$USER"
newgrp docker
```

---

## 3. Clonar el proyecto y configurar `.env`

```bash
mkdir -p ~/apps && cd ~/apps
git clone https://github.com/gabohdez1997/sync2k.git
cd sync2k
cp .env.example .env
```

Genera secretos seguros antes de editar `.env`:

```bash
echo "PG_PASSWORD=$(openssl rand -hex 16)"
echo "LOCAL_JWT_SECRET=$(openssl rand -hex 32)"
```

Edita `.env` (`nano .env`) y coloca:
- `PG_PASSWORD` igual en `PG_PASSWORD`, `LOCAL_PG_URL` y `SAAS_PG_URL`.
- `LOCAL_JWT_SECRET` con el hash de 64 caracteres generado.
- `CLOUDFLARE_TUNNEL_TOKEN` (se obtiene en el paso siguiente).

---

## 4. Configurar Cloudflare Tunnel (Zero Trust)

1. Entra a **Cloudflare Dashboard → Zero Trust → Networks → Tunnels → Create a tunnel**.
2. Selecciona **Cloudflared**, ponle nombre (ej. `sync2k-g3`) y copia el **token** que empieza por `eyJ...`.
3. Pega ese token en `CLOUDFLARE_TUNNEL_TOKEN=...` dentro de `.env`.
4. En la pestaña **Public Hostname** del túnel, agrega **un registro por cada empresa/dominio**:

| Subdomain | Domain | Service Type | URL |
|---|---|---|---|
| `sync2k` *(o principal)* | `tudominio.com` | `HTTP` | `sync2k:3000` |
| `app` | `galpe2021.com` | `HTTP` | `sync2k:3000` |
| `aldanet` | `tudominio.com` | `HTTP` | `sync2k:3000` |

> **Importante:** En **Additional application settings → HTTP Settings**, deja **vacío** `HTTP Host Header` para que Cloudflare envíe el dominio original de cada cliente y `sync2k` resuelva automáticamente la base de datos correcta.

*(Si algún dominio ya tenía un registro `CNAME` o `A` hacia Vercel en **Cloudflare DNS**, elimínalo primero o edítalo al hacer el corte para que Cloudflare pueda crear el `CNAME` al túnel `.cfargotunnel.com`).*

---

## 5. Levantar los contenedores

```bash
cd ~/apps/sync2k
docker compose --profile tunnel up -d --build
docker compose ps
docker logs -f sync2k-cloudflared
```

Debes ver `Registered tunnel connection` en `sync2k-cloudflared` y `sync2k-app` en estado `(healthy)`.

---

## 6. Restaurar los backups generados desde tu PC

1. Copia la carpeta del último backup (creada con `node scripts/backup-local.mjs`) hacia `~/apps/sync2k/backups/<fecha>/` en la VM (por ejemplo con `scp` o `rsync`).
2. Copia las imágenes locales:
   ```bash
   cp -a ~/apps/sync2k/backups/<fecha>/uploads/. ~/apps/sync2k/uploads/
   ```
3. Crea e importa cada BD dentro de `sync2k-postgres`:
   ```bash
   # Cargar variables PG_USER y PG_PASSWORD
   set -a; source ~/apps/sync2k/.env; set +a

   for db in sync2k_local sync2k_principal sync2k_galpe sync2k_aldanet; do
     docker exec -i sync2k-postgres psql -U "$PG_USER" -d postgres -c "CREATE DATABASE \"$db\";" || true
     docker exec -i sync2k-postgres psql -U "$PG_USER" -d "$db" < ~/apps/sync2k/backups/<fecha>/${db}.sql
   done
   ```
4. Reinicia `sync2k-app` para limpiar cachés iniciales:
   ```bash
   docker compose restart sync2k
   ```

---

## 7. Configurar dominios en Portal SuperAdmin

Entra con tu usuario SuperAdmin a `https://sync2k.tudominio.com/dashboard/superadmin/companies` → **Editar** en cada empresa y coloca en **Dominio / Subdominio (`app_domain`)** el mismo hostname configurado en Cloudflare (por ejemplo `app.galpe2021.com`, `aldanet.tudominio.com`, `sync2k.tudominio.com`).

---

## 8. Backups automáticos diarios y actualizaciones

### Cron diario a las 2:00 AM (requiere Node.js en la VM o `pg_dump` directo)
Ejemplo respaldando todas las BDs y `uploads/` directamente desde el host Linux sin depender de Node en el host:

```bash
crontab -e
```
Agregar (ajusta usuario/ruta si cambia):
```cron
0 2 * * * /usr/bin/docker exec sync2k-postgres pg_dumpall -U sync2k > /home/ubuntu/apps/sync2k/backups/pg_all_$(date +\%F).sql && find /home/ubuntu/apps/sync2k/backups -name "pg_all_*.sql" -mtime +14 -delete
```

### Actualizar cuando subas cambios a GitHub
```bash
cd ~/apps/sync2k
git pull origin main
docker compose --profile tunnel up -d --build
```
