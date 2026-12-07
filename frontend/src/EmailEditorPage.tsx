// Live-preview email template editor.
// Based on the panel's own Mail Templates editor (EmailTemplatesContainer), with a
// rendered preview of the *unsaved* subject and HTML alongside the editor.
import { faExclamationTriangle } from '@fortawesome/free-solid-svg-icons';
import { Badge, ColorInput, Popover, Tabs, Tooltip } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useDebouncedValue } from '@mantine/hooks';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { zod4Resolver } from 'mantine-form-zod-resolver';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { z } from 'zod';
import getEmailTemplate from '@/api/admin/settings/email-templates/getEmailTemplate.ts';
import getEmailTemplates from '@/api/admin/settings/email-templates/getEmailTemplates.ts';
import updateEmailTemplate from '@/api/admin/settings/email-templates/updateEmailTemplate.ts';
import getEmailVariables from '@/api/admin/settings/email-templates/variables/getEmailVariables.ts';
import updateEmailVariable from '@/api/admin/settings/email-templates/variables/updateEmailVariable.ts';
import { axiosInstance, httpErrorToHuman } from '@/api/axios.ts';
import Button from '@/elements/buttons/Button.tsx';
import { AdminCan } from '@/elements/Can.tsx';
import AdminContentContainer from '@/elements/containers/AdminContentContainer.tsx';
import MonacoEditor from '@/elements/editors/MonacoEditor.tsx';
import Alert from '@/elements/feedback/Alert.tsx';
import ErrorState from '@/elements/feedback/ErrorState.tsx';
import Spinner from '@/elements/feedback/Spinner.tsx';
import Switch from '@/elements/input/Switch.tsx';
import TextInput from '@/elements/input/TextInput.tsx';
import Divider from '@/elements/layout/Divider.tsx';
import Group from '@/elements/layout/Group.tsx';
import Paper from '@/elements/layout/Paper.tsx';
import Stack from '@/elements/layout/Stack.tsx';
import ConfirmationModal from '@/elements/modals/ConfirmationModal.tsx';
import NavLink from '@/elements/navigation/NavLink.tsx';
import Text from '@/elements/typography/Text.tsx';
import { queryKeys } from '@/lib/queryKeys.ts';
import { adminSettingsEmailVariableSchema } from '@/lib/schemas/admin/settings.ts';
import EmailVariablesSection from '@/pages/admin/settings/emailTemplates/EmailVariablesSection.tsx';
import { liveValidation } from '@/plugins/form/liveValidation.ts';
import { useUnsavedChanges } from '@/plugins/form/useFormDraft.ts';
import { useKeyboardShortcut } from '@/plugins/quick-actions/useKeyboardShortcuts.ts';
import { useResource } from '@/plugins/resource/useResource.ts';
import { useToast } from '@/providers/ToastProvider.tsx';
import { useTranslations } from '@/providers/TranslationProvider.tsx';

const BASE = '/api/admin/extensions/dev.tylerbravin.emailpreview';

type EmailVariable = z.infer<typeof adminSettingsEmailVariableSchema>;
type CodeEditor = import('monaco-editor').editor.IStandaloneCodeEditor;

const templateFormSchema = z.object({
  subject: z.string().min(1).max(255),
  enabled: z.boolean(),
});

interface RenderedPreview {
  subject: string;
  html: string;
  enabled: boolean;
  language: string;
  unknown_variables: string[];
}

const COLOR = /^(#[0-9a-f]{3,8}|rgba?\([^)]*\)|hsla?\([^)]*\))$/i;

const effectiveValue = (variable: EmailVariable) => variable.value ?? variable.defaultValue ?? '';

/** Bumps whenever any email variable query refetches (i.e. a variable was saved). */
function useVariablesVersion(): number {
  const queryClient = useQueryClient();
  const [version, setVersion] = useState(0);

  useEffect(
    () =>
      queryClient.getQueryCache().subscribe((event) => {
        const key = event.query.queryKey;
        if (
          event.type === 'updated' &&
          event.action.type === 'success' &&
          key[0] === 'admin' &&
          key[1] === 'emailTemplates' &&
          key[2] === 'variables'
        ) {
          setVersion((v) => v + 1);
        }
      }),
    [queryClient],
  );

  return version;
}

/**
 * On wide screens, sizes the editor to the window so only the panes scroll, not the page.
 * Measures the page chrome around the editor (header, padding, footer) by making the editor
 * taller than the window, so the page's outermost element is sized by its content, then gives
 * the editor whatever the window has left.
 */
function useFitToWindow(deps: unknown[]) {
  const ref = useRef<HTMLDivElement>(null);

  const fit = useCallback(() => {
    const el = ref.current;
    if (!el) return;

    if (!window.matchMedia('(min-width: 80em)').matches) {
      el.style.height = '';
      return;
    }

    let root: HTMLElement = el;
    while (root.parentElement && root.parentElement !== document.body) root = root.parentElement;

    el.style.height = `${window.innerHeight * 2}px`;
    const chrome = root.getBoundingClientRect().height - el.getBoundingClientRect().height;
    el.style.height = `${Math.max(520, Math.floor(window.innerHeight - chrome))}px`;
  }, []);

  useLayoutEffect(() => {
    fit();
    const frame = requestAnimationFrame(fit);
    window.addEventListener('resize', fit);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', fit);
    };
  }, deps);

  return ref;
}

/** A colour swatch that opens a picker and saves the variable's (English/default) value. */
function ColorSwatch({ variable, canEdit }: { variable: EmailVariable; canEdit: boolean }) {
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const current = effectiveValue(variable);
  const [opened, setOpened] = useState(false);
  const [value, setValue] = useState(current);
  const [saving, setSaving] = useState(false);

  useEffect(() => setValue(current), [current]);

  const save = () => {
    setSaving(true);
    updateEmailVariable(variable.templateIdentifier, variable.name, {
      value,
      valueTranslations: variable.valueTranslations,
    })
      .then(() => {
        queryClient.invalidateQueries({
          queryKey: queryKeys.admin.emailTemplates.variables(variable.templateIdentifier),
        });
        addToast(`Saved vars.${variable.name}`, 'success');
        setOpened(false);
      })
      .catch((err) => addToast(httpErrorToHuman(err), 'error'))
      .finally(() => setSaving(false));
  };

  const swatch = (
    <span
      className='tb-email-editor__swatch'
      style={{ background: current, cursor: canEdit ? 'pointer' : 'default' }}
      title={canEdit ? `${current} (click to change)` : current}
      onClick={(e) => {
        e.stopPropagation();
        if (canEdit) setOpened((o) => !o);
      }}
    />
  );

  if (!canEdit) return swatch;

  return (
    <Popover opened={opened} onChange={setOpened} position='right' withArrow shadow='md' trapFocus>
      <Popover.Target>{swatch}</Popover.Target>
      <Popover.Dropdown onClick={(e) => e.stopPropagation()}>
        <Stack gap='xs' w={240}>
          <Text size='xs' fw={600} style={{ fontFamily: 'var(--mantine-font-family-monospace)' }}>
            vars.{variable.name}
          </Text>
          <ColorInput
            value={value}
            onChange={setValue}
            format={value.startsWith('#') || value === '' ? 'hexa' : 'rgba'}
            withEyeDropper={false}
            popoverProps={{ withinPortal: false }}
          />
          <Group justify='flex-end' gap='xs'>
            <Button size='xs' variant='subtle' onClick={() => setOpened(false)}>
              Cancel
            </Button>
            <Button size='xs' loading={saving} disabled={value === current || value === ''} onClick={save}>
              Save
            </Button>
          </Group>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}

export default function EmailEditorPage() {
  const { addToast } = useToast();
  const { t, tReact } = useTranslations();
  const queryClient = useQueryClient();

  const [selectedIdentifier, setSelectedIdentifier] = useState<string | null>(null);
  const [showGlobals, setShowGlobals] = useState(false);
  const [editorContent, setEditorContent] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [language, setLanguage] = useState('');
  const [rightTab, setRightTab] = useState<string | null>('preview');
  const [variableFilter, setVariableFilter] = useState('');
  const editorRef = useRef<CodeEditor | null>(null);

  const form = useForm<z.infer<typeof templateFormSchema>>({
    initialValues: { subject: '', enabled: true },
    ...liveValidation,
    validate: zod4Resolver(templateFormSchema),
  });

  const {
    data: templates,
    loading: templatesLoading,
    error: templatesError,
    refetch: refetchTemplates,
  } = useResource({
    queryKey: queryKeys.admin.emailTemplates.all(),
    queryFn: getEmailTemplates,
  });

  useEffect(() => {
    if (selectedIdentifier === null && templates?.length) {
      setSelectedIdentifier(templates[0].identifier);
    }
  }, [templates]);

  const {
    data: template,
    loading: templateLoading,
    error: templateError,
    refetch: refetchTemplate,
  } = useResource({
    queryKey: queryKeys.admin.emailTemplates.detail(selectedIdentifier!),
    queryFn: () => getEmailTemplate(selectedIdentifier!),
    enabled: selectedIdentifier !== null,
  });

  const { data: templateVariables } = useResource({
    queryKey: queryKeys.admin.emailTemplates.variables(selectedIdentifier),
    queryFn: () => getEmailVariables(selectedIdentifier),
    enabled: selectedIdentifier !== null,
  });

  const { data: globalVariables } = useResource({
    queryKey: queryKeys.admin.emailTemplates.variables(null),
    queryFn: () => getEmailVariables(null),
  });

  useEffect(() => {
    if (!template) return;

    const values = {
      subject: template.subject ?? template.defaultSubject,
      enabled: template.enabled,
    };

    form.setValues(values);
    form.resetDirty(values);
    setEditorContent('');
  }, [template]);

  const handleSelect = (identifier: string) => {
    setShowGlobals(false);
    setSelectedIdentifier(identifier);
    setEditorContent('');
  };

  const effectiveContent = template
    ? editorContent !== ''
      ? editorContent
      : (template.content ?? template.defaultContent)
    : '';
  const isContentDirty =
    template !== undefined && editorContent !== '' && editorContent !== (template.content ?? template.defaultContent);
  const isDirty = isContentDirty || form.isDirty();

  const blocker = useUnsavedChanges('devTylerbravinEmailEditor', isDirty);
  const layoutRef = useFitToWindow([showGlobals, !!template, !!templates]);

  // ---- Live preview -------------------------------------------------------
  const variablesVersion = useVariablesVersion();
  const [debouncedContent] = useDebouncedValue(effectiveContent, 400);
  const [debouncedSubject] = useDebouncedValue(form.values.subject, 400);
  const [debouncedLanguage] = useDebouncedValue(language, 400);

  const preview = useQuery({
    queryKey: [
      'dev.tylerbravin.emailpreview',
      selectedIdentifier,
      debouncedSubject,
      debouncedContent,
      debouncedLanguage,
      variablesVersion,
    ],
    enabled: selectedIdentifier !== null && !!template,
    placeholderData: (previous) => previous,
    retry: false,
    queryFn: async () => {
      const { data } = await axiosInstance.post(`${BASE}/preview`, {
        identifier: selectedIdentifier,
        language: debouncedLanguage.trim() || null,
        subject: debouncedSubject || null,
        content: debouncedContent || null,
      });
      return data as RenderedPreview;
    },
  });

  // ---- Actions ------------------------------------------------------------
  const doSave = () => {
    if (!selectedIdentifier || !template) return;

    setSaving(true);

    const payload: { content?: string | null; subject?: string | null; enabled?: boolean } = {
      enabled: form.values.enabled,
    };
    if (form.isDirty('subject')) {
      payload.subject = form.values.subject === template.defaultSubject ? null : form.values.subject;
    }
    if (isContentDirty) payload.content = editorContent;

    updateEmailTemplate(selectedIdentifier, payload)
      .then(() => {
        queryClient.invalidateQueries({ queryKey: queryKeys.admin.emailTemplates.detail(selectedIdentifier!) });
        addToast(t('pages.admin.settings.tabs.mailTemplates.page.toast.saved', {}), 'success');
      })
      .catch((err) => addToast(httpErrorToHuman(err), 'error'))
      .finally(() => setSaving(false));
  };

  // Ctrl/Cmd+S (or whatever the user bound to the panel's own Save shortcut).
  const saveRef = useRef(doSave);
  saveRef.current = () => {
    if (!showGlobals && isDirty && !saving) doSave();
  };
  useKeyboardShortcut('s', () => saveRef.current(), { id: 'general.save' });

  const doReset = () => {
    if (!selectedIdentifier || !template) return;

    setConfirmReset(false);
    setSaving(true);
    updateEmailTemplate(selectedIdentifier, {
      content: null,
      subject: null,
      enabled: template.defaultEnabled,
    })
      .then(() => {
        queryClient.invalidateQueries({ queryKey: queryKeys.admin.emailTemplates.detail(selectedIdentifier!) });
        setEditorContent('');
        addToast(t('pages.admin.settings.tabs.mailTemplates.page.toast.reset', {}), 'success');
      })
      .catch((err) => addToast(httpErrorToHuman(err), 'error'))
      .finally(() => setSaving(false));
  };

  const doSendTest = () => {
    if (!selectedIdentifier) return;

    setSending(true);
    axiosInstance
      .post(`${BASE}/send-test`, { identifier: selectedIdentifier })
      .then(({ data }) => addToast(`Test email (saved version) sent to ${data.sent_to}.`, 'success'))
      .catch((err) => addToast(httpErrorToHuman(err), 'error'))
      .finally(() => setSending(false));
  };

  /** Inserts `{{ name }}` at the cursor; copies it instead with Ctrl/Cmd, or when no editor is open. */
  const insertVariable = (name: string, copy: boolean) => {
    const text = `{{ ${name} }}`;
    const editor = editorRef.current;

    if (!copy && editor && !showGlobals) {
      const selection = editor.getSelection();
      if (selection) {
        editor.executeEdits('dev.tylerbravin.emailpreview', [{ range: selection, text, forceMoveMarkers: true }]);
        editor.focus();
        return;
      }
    }

    navigator.clipboard
      ?.writeText(text)
      .then(() => addToast(`Copied ${text}`, 'success'))
      .catch(() => {});
  };

  // ---- Layout -------------------------------------------------------------
  const filter = variableFilter.trim().toLowerCase();
  const templateVariableNames = new Set((templateVariables ?? []).map((v) => v.name));
  const variableGroups: { title: string; items: { name: string; variable?: EmailVariable }[] }[] = [
    {
      title: 'Built-in',
      items: (template?.availableVariables ?? []).filter((v) => !v.startsWith('vars.')).map((name) => ({ name })),
    },
    {
      title: 'Template',
      items: (templateVariables ?? []).map((variable) => ({ name: `vars.${variable.name}`, variable })),
    },
    {
      title: 'Global',
      items: (globalVariables ?? [])
        .filter((variable) => !templateVariableNames.has(variable.name))
        .map((variable) => ({ name: `vars.${variable.name}`, variable })),
    },
  ]
    .map((group) => ({ ...group, items: group.items.filter((item) => item.name.toLowerCase().includes(filter)) }))
    .filter((group) => group.items.length > 0);

  const heading = (label: string) => (
    <div className='tb-email-editor__heading'>
      <Text size='xs' fw={600} c='dimmed' tt='uppercase' style={{ letterSpacing: '0.05em' }}>
        {label}
      </Text>
    </div>
  );

  const sidebar = (
    <Paper withBorder radius='md' className='tb-email-editor__sidebar'>
      {heading(t('pages.admin.settings.tabs.mailTemplates.page.sidebar.templates', {}))}
      <Divider />
      <Stack gap={0} p='xs'>
        <NavLink
          label={t('pages.admin.settings.tabs.mailTemplates.page.sidebar.globalVariables', {})}
          active={showGlobals}
          onClick={() => setShowGlobals(true)}
          styles={{ label: { fontSize: 'var(--mantine-font-size-sm)' } }}
        />
      </Stack>
      <Divider />
      <Stack gap={0} p='xs'>
        {!templates &&
          (templatesError && !templatesLoading ? (
            <ErrorState error={httpErrorToHuman(templatesError)} onRetry={refetchTemplates} />
          ) : (
            <Spinner.Centered />
          ))}
        {templates?.map((tpl) => (
          <NavLink
            key={tpl.identifier}
            label={tpl.identifier}
            active={!showGlobals && selectedIdentifier === tpl.identifier}
            onClick={() => handleSelect(tpl.identifier)}
            styles={{
              label: {
                fontSize: 'var(--mantine-font-size-sm)',
                fontFamily: 'var(--mantine-font-family-monospace)',
              },
            }}
          />
        ))}
      </Stack>

      {template && (
        <>
          <Divider />
          {heading(t('pages.admin.settings.tabs.mailTemplates.page.sidebar.availableVariables', {}))}
          <Divider />
          <div className='tb-email-editor__variables'>
            <TextInput
              size='xs'
              placeholder='Filter variables'
              value={variableFilter}
              onChange={(e) => setVariableFilter(e.currentTarget.value)}
            />
            <Text size='xs' c='dimmed' mt={6}>
              {showGlobals ? 'Click to copy.' : 'Click to insert at the cursor, Ctrl+click to copy.'}
            </Text>
            {variableGroups.map((group) => (
              <div key={group.title}>
                <Text size='xs' fw={600} c='dimmed' mt='sm' mb={2}>
                  {group.title}
                </Text>
                {group.items.map(({ name, variable }) => (
                  <div
                    key={name}
                    className='tb-email-editor__variable'
                    title={showGlobals ? `Copy {{ ${name} }}` : `Insert {{ ${name} }} (Ctrl+click to copy)`}
                    onClick={(e) => insertVariable(name, e.ctrlKey || e.metaKey)}
                  >
                    <span>{`{{ ${name} }}`}</span>
                    {variable && COLOR.test(effectiveValue(variable).trim()) && (
                      <AdminCan
                        action='email-templates.update'
                        renderOnCant={<ColorSwatch variable={variable} canEdit={false} />}
                      >
                        <ColorSwatch variable={variable} canEdit />
                      </AdminCan>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </>
      )}
    </Paper>
  );

  const previewPanel = (
    <Paper withBorder radius='md' className='tb-email-editor__preview'>
      <Tabs
        value={showGlobals ? 'preview' : rightTab}
        onChange={setRightTab}
        keepMounted={false}
        className='tb-email-editor__tabs'
      >
        <Tabs.List>
          <Tabs.Tab value='preview'>
            {showGlobals ? `Live preview · ${selectedIdentifier ?? ''}` : 'Live preview'}
          </Tabs.Tab>
          {!showGlobals && <Tabs.Tab value='variables'>Variables</Tabs.Tab>}
        </Tabs.List>

        <Tabs.Panel value='preview' className='tb-email-editor__tabpanel'>
          <div className='tb-email-editor__preview-body'>
            <Group justify='space-between' align='end' wrap='wrap' gap='xs'>
              <TextInput
                label='Preview language'
                placeholder='Blank = your language (e.g. de, fr)'
                style={{ flex: 1, minWidth: 200 }}
                value={language}
                onChange={(e) => setLanguage(e.currentTarget.value)}
              />
              <Group gap='xs'>
                {preview.isFetching && <Spinner size={16} />}
                {preview.data && <Badge variant='light'>{preview.data.language}</Badge>}
                <Tooltip label='Sends the saved version of this template to your own email address'>
                  <Button size='xs' variant='light' onClick={doSendTest} loading={sending}>
                    Send test to me
                  </Button>
                </Tooltip>
              </Group>
            </Group>

            {!form.values.enabled && (
              <Alert mt='sm' color='yellow' icon={faExclamationTriangle}>
                This template is disabled, so the panel will not send it.
              </Alert>
            )}

            {preview.error ? (
              <Alert mt='sm' color='red' icon={faExclamationTriangle}>
                {httpErrorToHuman(preview.error)}
              </Alert>
            ) : null}

            {!preview.error && preview.data && preview.data.unknown_variables.length > 0 && (
              <Alert mt='sm' color='yellow' icon={faExclamationTriangle}>
                Not defined, so they render as nothing:{' '}
                {preview.data.unknown_variables.map((name, i) => (
                  <span key={name}>
                    {i > 0 && ', '}
                    <code>{name}</code>
                  </span>
                ))}
              </Alert>
            )}

            {preview.data && (
              <>
                <Text size='sm' mt='sm' mb='xs'>
                  <Text span fw={600}>
                    Subject:
                  </Text>{' '}
                  {preview.data.subject}
                </Text>
                <iframe
                  title='Email preview'
                  sandbox=''
                  srcDoc={preview.data.html}
                  className='tb-email-editor__frame'
                  style={{ opacity: preview.error ? 0.5 : 1 }}
                />
              </>
            )}
          </div>
        </Tabs.Panel>

        {!showGlobals && (
          <Tabs.Panel value='variables' className='tb-email-editor__tabpanel'>
            <div className='tb-email-editor__variables-pane'>
              {selectedIdentifier && (
                <EmailVariablesSection templateIdentifier={selectedIdentifier} className='absolute inset-0' />
              )}
            </div>
          </Tabs.Panel>
        )}
      </Tabs>
    </Paper>
  );

  const editorPanel = (
    <Paper withBorder radius='md' className='tb-email-editor__pane'>
      {!template ? (
        <div className='flex items-center justify-center h-64'>
          {templateError && !templateLoading ? (
            <ErrorState error={httpErrorToHuman(templateError)} onRetry={refetchTemplate} />
          ) : (
            <Spinner />
          )}
        </div>
      ) : (
        <>
          <div className='tb-email-editor__toolbar'>
            <Group justify='space-between'>
              <Text size='sm' fw={500} style={{ fontFamily: 'var(--mantine-font-family-monospace)' }}>
                {selectedIdentifier}
                {isDirty && (
                  <Badge ml='xs' size='xs' color='yellow' variant='light'>
                    unsaved
                  </Badge>
                )}
              </Text>
              <Group gap='xs'>
                <AdminCan action={['settings.read', 'email-templates.update']}>
                  <Button size='xs' variant='subtle' onClick={() => setConfirmReset(true)} disabled={saving}>
                    {t('common.tooltip.resetToDefault', {})}
                  </Button>
                </AdminCan>
                <AdminCan action={['settings.read', 'email-templates.update']} cantSave>
                  <Tooltip label='Ctrl+S'>
                    <Button size='xs' loading={saving} disabled={!isDirty} onClick={doSave}>
                      {t('common.button.save', {})}
                    </Button>
                  </Tooltip>
                </AdminCan>
              </Group>
            </Group>
          </div>
          <Divider />
          <Stack gap='md' p='md'>
            <Group align='flex-start'>
              <TextInput
                label={t('pages.admin.settings.tabs.mailTemplates.page.form.subject', {})}
                className='flex-1'
                required
                key={form.key('subject')}
                {...form.getInputProps('subject')}
              />
              <Switch
                label={t('common.form.enabled', {})}
                mt='xl'
                key={form.key('enabled')}
                {...form.getInputProps('enabled', { type: 'checkbox' })}
              />
            </Group>
          </Stack>
          <Divider />
          <div className='tb-email-editor__code'>
            <div className='absolute inset-0'>
              <MonacoEditor
                height='100%'
                language='html'
                value={effectiveContent}
                options={{
                  automaticLayout: true,
                  stickyScroll: { enabled: false },
                  minimap: { enabled: false },
                  codeLens: false,
                  scrollBeyondLastLine: false,
                  smoothScrolling: false,
                  inertialScroll: true,
                  wordWrap: 'on',
                }}
                onMount={(editor) => {
                  editorRef.current = editor;
                  editor.onDidDispose(() => {
                    if (editorRef.current === editor) editorRef.current = null;
                  });
                }}
                onChange={(value) => setEditorContent(value ?? '')}
              />
            </div>
          </div>
        </>
      )}
    </Paper>
  );

  return (
    <AdminContentContainer
      title='Email Editor'
      subtitle='Edit email templates with a live preview. Changes are previewed instantly and only applied when you click Save.'
    >
      <ConfirmationModal
        title={t('common.modal.unsavedChanges.title', {})}
        opened={blocker.state === 'blocked'}
        onClose={() => blocker.reset()}
        onConfirmed={() => blocker.proceed()}
        confirm={t('common.button.leavePage', {})}
      >
        {t('common.modal.unsavedChanges.content', {}).md()}
      </ConfirmationModal>
      <ConfirmationModal
        title={t('pages.admin.settings.tabs.mailTemplates.page.modal.reset.title', {})}
        opened={confirmReset}
        onClose={() => setConfirmReset(false)}
        onConfirmed={doReset}
        confirm={t('common.button.reset', {})}
      >
        {tReact('pages.admin.settings.tabs.mailTemplates.page.modal.reset.content', {
          identifier: selectedIdentifier ?? '',
        })}
      </ConfirmationModal>

      <div className='tb-email-editor' ref={layoutRef}>
        {sidebar}

        {/* Keep the template editor mounted while Global Variables is open, so unsaved edits survive. */}
        <div className='tb-email-editor__slot' style={{ display: showGlobals ? 'none' : undefined }}>
          {editorPanel}
        </div>
        {showGlobals && (
          <div className='tb-email-editor__slot'>
            <EmailVariablesSection templateIdentifier={null} className='tb-email-editor__globals' />
          </div>
        )}

        {previewPanel}
      </div>
    </AdminContentContainer>
  );
}
