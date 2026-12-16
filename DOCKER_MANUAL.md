# Manual de Despliegue con Docker y Docker Compose (MINETRACE ERP)

Este manual detalla los pasos para instalar, compilar todas las dependencias y desplegar **MINETRACE ERP** directamente desde **`https://github.com/vpolooro/Minetrace_demo.git`** en la carpeta **`/DATA/AppData/tracemine`** del servidor **`192.168.30.100`** usando **Docker Compose**.

---

## Prerrequisitos en el Servidor (`192.168.30.100`)
1. **Docker Engine** (versión 24.0 o superior) y **Docker Compose v2**.
2. **MariaDB** ya instalada y escuchando en `192.168.30.100:3306` (con acceso permitido desde la red puente de Docker).
3. Puerto **4000** libre en el firewall del servidor.
4. **No necesitas instalar Node.js ni npm en el servidor**: Docker Compose descarga el código desde GitHub e instala todas las dependencias dentro del contenedor automáticamente.

---

## Paso 1: Preparar la Carpeta `/DATA/AppData/tracemine`
En el servidor `192.168.30.100`, crea la carpeta de instalación y clona el repositorio oficial (o coloca ahí el archivo `docker-compose.yml`):

```bash
mkdir -p /DATA/AppData
git clone https://github.com/vpolooro/Minetrace_demo.git /DATA/AppData/tracemine
cd /DATA/AppData/tracemine
```

> **Nota:** El archivo `docker-compose.yml` apunta directamente a `https://github.com/vpolooro/Minetrace_demo.git` como origen de compilación (`build.context`), por lo que Docker Compose obtiene siempre el código fuente del repositorio al construir la imagen.

---

## Paso 2: Verificar Base de Datos SQL y Variables de Entorno
1. Asegúrate de haber importado el esquema `database/schema_mariadb.sql` en tu servidor MariaDB (`minetracesql`):

```bash
mysql -h 192.168.30.100 -u root -p < /DATA/AppData/tracemine/database/schema_mariadb.sql
```

2. El archivo `docker-compose.yml` ya viene configurado para conectar con esa base de datos:
   - `PORT=4000`
   - `MARIADB_HOST=192.168.30.100`
   - `MARIADB_PORT=3306`
   - `MARIADB_USER=root`
   - `MARIADB_DATABASE=minetracesql`
3. Si deseas sobrescribir `JWT_SECRET` o `MARIADB_PASSWORD` sin editar `docker-compose.yml`, crea un archivo `/DATA/AppData/tracemine/.env` antes de levantar el contenedor.

---

## Paso 3: Instalar Dependencias, Compilar y Levantar con Docker Compose
Desde `/DATA/AppData/tracemine`, ejecuta:

```bash
cd /DATA/AppData/tracemine
docker compose up --build -d
```

### ¿Qué realiza este comando automáticamente?
1. Descarga el código fuente desde `https://github.com/vpolooro/Minetrace_demo.git`.
2. Descarga la imagen base `node:22-alpine` e instala **todas las dependencias del proyecto** (`next`, `react`, `mysql2`, `jspdf`, `jspdf-autotable`, `lucide-react`, `motion`, Tailwind CSS, TypeScript, etc.) dentro del contenedor.
3. Compila la aplicación Next.js en modo optimizado `standalone` e incluye los recursos estáticos (`public/`) y el esquema SQL (`database/`).
4. Arranca el contenedor `minetrace_app` en el puerto `4000` conectado directamente a `192.168.30.100:3306`.

---

## Paso 4: Verificar el Estado del Contenedor
Comprueba que el contenedor esté activo y saludable (`healthy`):

```bash
cd /DATA/AppData/tracemine
docker compose ps
```

Para consultar los registros en tiempo real:

```bash
cd /DATA/AppData/tracemine
docker compose logs -f app
```

---

## Paso 5: Acceso a la Aplicación
Abre tu navegador web y accede a:
- **`http://192.168.30.100:4000`**

### Credenciales iniciales por defecto (Administrador):
- **Usuario:** `admin`
- **Contraseña:** `admin123` *(Cambia la contraseña desde Administración → Usuarios tras el primer acceso).*

---

## Comandos Útiles de Mantenimiento (en `/DATA/AppData/tracemine`)

- **Detener el contenedor:**
  ```bash
  cd /DATA/AppData/tracemine && docker compose down
  ```
- **Actualizar desde `https://github.com/vpolooro/Minetrace_demo.git` y recompilar:**
  ```bash
  cd /DATA/AppData/tracemine
  git pull origin main
  docker compose build --no-cache && docker compose up -d
  ```
- **Reiniciar la aplicación:**
  ```bash
  cd /DATA/AppData/tracemine && docker compose restart app
  ```
