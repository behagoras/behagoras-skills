---
name: gemini-statusline
description: Aplica, audita o revierte el preset nativo de status line para Gemini CLI.
---

# Gemini Statusline

Usa esta skill cuando el usuario quiera configurar la barra inferior (footer) de Gemini CLI con el preset de Behagoras, auditar si esta activo, imprimir el JSON recomendado o revertir un backup.

## Contexto

Gemini CLI utiliza la seccion `ui` y `ui.footer` dentro de `settings.json` (`~/.gemini/settings.json` o `$GEMINI_HOME/settings.json`) para renderizar su statusline/footer mediante Ink.

El preset recomendado esta definido en `${PLUGIN_ROOT}/statusline-items.json` y se aplica ejecutando:

```bash
node "${PLUGIN_ROOT}/scripts/apply-gemini-statusline.mjs"
```

Si `PLUGIN_ROOT` no esta disponible, usa la ruta del plugin instalado o del checkout local.

## Aplicar

1. Confirma el destino: `$GEMINI_HOME/settings.json` si `GEMINI_HOME` existe; si no, `~/.gemini/settings.json`.
2. Ejecuta primero un dry-run:

```bash
node "${PLUGIN_ROOT}/scripts/apply-gemini-statusline.mjs" --dry-run
```

3. Aplica el preset:

```bash
node "${PLUGIN_ROOT}/scripts/apply-gemini-statusline.mjs"
```

4. Reporta el path del backup creado. Si el config no existia previamente o no hubo cambios, reporta el estado correspondiente.

## Auditar

Lee el config efectivo (`settings.json`) o el archivo indicado por el usuario y revisa:

- que exista `ui.footer`
- que `ui.hideFooter` sea `false`
- que `ui.footer.items` contenga los elementos del preset (`model`, `context`, `tokens`, `memory`, `cwd`, `sandbox`)
- que `ui.footer.showLabels` sea `true`

Para imprimir el bloque JSON recomendado sin tocar archivos:

```bash
node "${PLUGIN_ROOT}/scripts/print-gemini-statusline-config.mjs"
```

## Revertir

Usa el backup timestamped creado por el aplicador:

```bash
node "${PLUGIN_ROOT}/scripts/apply-gemini-statusline.mjs" --revert /path/to/settings.json.bak-YYYYMMDD-HHMMSS
```

Si el backup no sigue el patron `settings.json.bak-YYYYMMDD-HHMMSS`, pasa tambien `--config /path/to/settings.json`.

## No Hacer

- No edites ni borres claves fuera de `ui.footer` o `ui.hideFooter` en `settings.json`.
- No intentes pasar comandos arbitrarios en shell como hook de footer; Gemini CLI gestiona su statusline nativamente a traves de `ui.footer`.
