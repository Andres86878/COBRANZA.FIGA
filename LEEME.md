# Kromatik Despacho · Sistema de Notas de Despacho y Cobranza

Carpeta lista para usar en computadora, tablet o celular (funciona directo abriendo `index.html`, sin instalación).

## Cómo abrirlo
1. Haz doble clic en **`index.html`** para abrirlo directo en tu navegador (Chrome, Edge, Safari).
2. Para usarlo desde el celular con tu propio enlace, sube esta carpeta completa (`index.html`, `styles.css` y `app.js`) a **Netlify Drop**, **GitHub Pages** o **Vercel**.

## Funciones principales
- **Acceso privado por cuenta:** cada persona crea su usuario y contraseña (cifrada con SHA-256 + ojito para mostrar/ocultar) y tiene sus clientes, notas y ajustes totalmente separados, con cambio de contraseña y cierre de sesión en 1 clic.
- **Clientes guardados una sola vez** con historial y estado de cuenta.
- **Notas de despacho rápidas sin catálogo previo:** escribe código, producto, cantidad, precio y `%` de descuento por producto (o aplica un descuento rápido a todos).
- **Control mensual visual:** **Verde** = pagada · **Rojo** = sin pagar / vencida · **Amarillo** = abonada.
- **Tasas BCV Dólar y BCV Euro por separado:** se actualizan automáticamente día a día al abrir la app (con botón `Actualizar hoy`, edición manual offline y selector por nota: ambas BCV, solo BCV Dólar, solo BCV Euro o solo `$`).
- **Impresión / PDF limpio**, cobro en 1 clic por **WhatsApp**, exportación a **Excel (.CSV)** y copia de seguridad **.JSON**.

## Primer uso
- Incluye ejemplos precargados (con notas en **Julio** y el mes actual) para probarlo al instante.
- Cuando quieras empezar con tus clientes reales, entra en **Ajustes → Empezar en blanco (Borrar todo)** y guarda los datos/logo de tu negocio.
