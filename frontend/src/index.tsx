import { faEnvelopeOpenText } from '@fortawesome/free-solid-svg-icons';
import { Extension, ExtensionContext } from 'shared';
import EmailEditorPage from './EmailEditorPage.tsx';

class DevTylerbravinEmailpreviewExtension extends Extension {
  public cardConfigurationPage: React.FC | null = null;
  public cardComponent: React.FC | null = null;

  public initialize(ctx: ExtensionContext): void {
    ctx.extensionRegistry.enterRoutes((routes) =>
      routes.addAdminRoute({
        name: () => 'Email Editor',
        icon: faEnvelopeOpenText,
        path: '/email-editor',
        element: EmailEditorPage,
        permission: ['email-templates.read'],
        category: 'system',
      }),
    );
  }
}

export default new DevTylerbravinEmailpreviewExtension();
