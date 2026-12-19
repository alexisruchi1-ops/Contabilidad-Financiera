# Hub · Contabilidad Financiera (Curso de Carlos A. Rapisarda, FCE-UBA)

Sitio estático publicado con GitHub Pages, con datos en Supabase.

- `index.html`: hub de alumnos (en construcción).
- `docentes/`: panel docente con usuario propio por docente.
- `assets/`: estilos con la identidad visual de las presentaciones, configuración y librería de Supabase.
- `sql/`: scripts para crear la base en Supabase (correr en orden en el SQL Editor).
- `materiales/`: copias de presentaciones y Excel publicadas para los alumnos, en una carpeta por tema (`materiales/U5/...`).

Cada cambio que hace un docente queda registrado en la tabla `historial` (quién, cuándo, valor anterior y nuevo) y se consulta en la pestaña *Historial* del panel.
