# Despliegue de la migración 072 (pertenencia a negocios en app_metadata)

1. **Auditar** (solo lectura): `072_pre_apply.sql` en el SQL Editor. Una cuenta que no
   reconozcas en un negocio ajeno, o que "dice ser admin" sin serlo, se corrige antes:
   quitar `organization_id` / `is_platform_admin` de su user_metadata.
   La señal "no aparece en el equipo" sola es débil: el alta no guardaba `staff.user_id`.
2. **Aplicar** `migrations/072_org_membership_app_metadata.sql`. Respalda los metadatos en
   `private.auth_metadata_backup_072`.
3. **Desplegar el código de inmediato.** El código nuevo sin la migración deja a todos sin
   negocio; la migración sin el código nuevo deja sin negocio a quien se registre en medio.
4. **Revisar rezagados** (registros ocurridos entre 2 y 3). Revisar uno por uno, no copiar a ciegas:

   ```sql
   select id, email, created_at, raw_user_meta_data ->> 'organization_id' as org
     from auth.users
    where raw_user_meta_data ? 'organization_id' and not coalesce(raw_app_meta_data, '{}') ? 'organization_id';
   ```

Para dar de alta o mover una cuenta a mano:

```sql
update auth.users set raw_app_meta_data = raw_app_meta_data || '{"organization_id":"<uuid>"}' where email = '<correo>';
```

No restaures la función `current_organization_id()` anterior: reabre la falla.
