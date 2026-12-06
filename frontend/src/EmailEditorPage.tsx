// Live-preview email template editor.
// Based on the panel's own Mail Templates editor (EmailTemplatesContainer), with a
// rendered preview of the *unsaved* subject and HTML alongside the editor.
import { faExclamationTriangle } from '@fortawesome/free-solid-svg-icons';
import { Badge, Tabs } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useDebouncedValue } from '@mantine/hooks';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { zod4Resolver } from 'mantine-form-zod-resolver';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import getEmailTemplate from '@/api/admin/settings/email-templates/getEmailTemplate.ts';
import getEmailTemplates from '@/api/admin/settings/email-templates/getEmailTemplates.ts';
import updateEmailTemplate from '@/api/admin/settings/email-templates/updateEmailTemplate.ts';
import getEmailVariables from '@/api/admin/settings/email-templates/variables/getEmailVariables.ts';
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
import EmailVariablesSection from '@/pages/admin/settings/emailTemplates/EmailVariablesSection.tsx';
import { liveValidation } from '@/plugins/form/liveValidation.ts';
import { useUnsavedChanges } from '@/plugins/form/useFormDraft.ts';
import { useResource } from '@/plugins/resource/useResource.ts';
import { useToast } from '@/providers/ToastProvider.tsx';
import { useTranslations } from '@/providers/TranslationProvider.tsx';

const BASE = '/api/admin/extensions/dev.tylerbravin.emailpreview';

const templateFormSchema = z.object({
  subject: z.string().min(1).max(255),
  enabled: z.boolean(),
});

interface RenderedPreview {
  subject: string;
  html: string;
  enabled: boolean;
  language: string;
}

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

export default function EmailEditorPage() {
  const { addToast } = useToast();
  const { t, tReact } = useTranslations();
  const queryClient = useQueryClient();

  const [selectedIdentifier, setSelectedIdentifier] = useState<string | null>(null);
  const [editorContent, setEditorContent] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [language, setLanguage] = useState('');
  const [rightTab, setRightTab] = useState<string | null>('preview');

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
    enabled: selectedIdentifier !== null,
  });

  const variableNames = [
    ...new Set([...(templateVariables ?? []), ...(globalVariables ?? [])].map((variable) => `vars.${variable.name}`)),
  ];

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

  const blocker = useUnsavedChanges('devTylerbravinEmailEditor', isContentDirty || form.isDirty());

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

  // ---- Layout -------------------------------------------------------------
  const sidebar = (
    <Paper withBorder radius='md' className='flex! flex-col overflow-hidden shrink-0 xl:w-64 w-full xl:self-start'>
      <div className='px-3 py-2.5 bg-(--mantine-color-default)'>
        <Text size='xs' fw={600} c='dimmed' tt='uppercase' style={{ letterSpacing: '0.05em' }}>
          {t('pages.admin.settings.tabs.mailTemplates.page.sidebar.templates', {})}
        </Text>
      </div>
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
            active={selectedIdentifier === tpl.identifier}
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
          <div className='px-3 py-2.5 bg-(--mantine-color-default)'>
            <Text size='xs' fw={600} c='dimmed' tt='uppercase' style={{ letterSpacing: '0.05em' }}>
              {t('pages.admin.settings.tabs.mailTemplates.page.sidebar.availableVariables', {})} · click to copy
            </Text>
          </div>
          <Divider />
          <Stack gap={2} p='xs'>
            {[...template.availableVariables, ...variableNames].map((variable) => (
              <Text
                key={variable}
                size='xs'
                px='xs'
                py={2}
                title={`{{ ${variable} }} (click to copy)`}
                onClick={() => {
                  navigator.clipboard
                    ?.writeText(`{{ ${variable} }}`)
                    .then(() => addToast(`Copied {{ ${variable} }}`, 'success'))
                    .catch(() => {});
                }}
                style={{
                  fontFamily: 'var(--mantine-font-family-monospace)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  cursor: 'pointer',
                  borderRadius: 4,
                }}
                className='hover:bg-(--mantine-color-default-hover)'
              >
                {`{{ ${variable} }}`}
              </Text>
            ))}
          </Stack>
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

      <div className='flex flex-col xl:flex-row gap-4'>
        {sidebar}

        {/* Editor */}
        <Paper withBorder radius='md' className='flex! flex-col flex-1 min-w-0 overflow-hidden'>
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
              <div className='px-4 py-2.5 bg-(--mantine-color-default) shrink-0'>
                <Group justify='space-between'>
                  <Text size='sm' fw={500} style={{ fontFamily: 'var(--mantine-font-family-monospace)' }}>
                    {selectedIdentifier}
                    {(isContentDirty || form.isDirty()) && (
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
                      <Button
                        size='xs'
                        loading={saving}
                        disabled={!isContentDirty && !form.isDirty()}
                        onClick={doSave}
                      >
                        {t('common.button.save', {})}
                      </Button>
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
              <div className='relative flex-1 min-h-[70vh]'>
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
                    onChange={(value) => setEditorContent(value ?? '')}
                  />
                </div>
              </div>
            </>
          )}
        </Paper>

        {/* Preview + variables */}
        <Paper withBorder radius='md' className='flex-1 min-w-0 overflow-hidden' style={{ display: 'block' }}>
          <Tabs value={rightTab} onChange={setRightTab} keepMounted={false}>
            <Tabs.List>
              <Tabs.Tab value='preview'>Live preview</Tabs.Tab>
              <Tabs.Tab value='variables'>Variables</Tabs.Tab>
            </Tabs.List>

            <Tabs.Panel value='preview'>
              <div style={{ padding: 'var(--mantine-spacing-md)', width: '100%' }}>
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
                    <Button size='xs' variant='light' onClick={doSendTest} loading={sending}>
                      Send test to me
                    </Button>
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
                      style={{
                        display: 'block',
                        width: '100%',
                        height: '72vh',
                        border: '1px solid var(--mantine-color-default-border)',
                        borderRadius: 8,
                        background: '#ffffff',
                        opacity: preview.error ? 0.5 : 1,
                      }}
                    />
                  </>
                )}
              </div>
            </Tabs.Panel>

            <Tabs.Panel value='variables'>
              <div style={{ position: 'relative', width: '100%', height: '80vh' }}>
                {selectedIdentifier && (
                  <EmailVariablesSection templateIdentifier={selectedIdentifier} className='absolute inset-0' />
                )}
              </div>
            </Tabs.Panel>
          </Tabs>
        </Paper>
      </div>

      <Text size='xs' c='dimmed' mt='sm'>
        Global variables (shared by every template) are still edited on Settings → Mail Templates → Global Variables.
        &ldquo;Send test to me&rdquo; sends the saved version.
      </Text>
    </AdminContentContainer>
  );
}
