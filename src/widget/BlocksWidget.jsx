import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Portal } from 'react-portal';
import { v4 as uuid } from 'uuid';
import isEqual from 'lodash/isEqual';
import pick from 'lodash/pick';
import { Form as UIForm } from 'semantic-ui-react';
import { createPortal } from 'react-dom';
import Sidebar from '@plone/volto/components/manage/Sidebar/Sidebar';
import Form from '@plone/volto/components/manage/Form/Form';
import FormFieldWrapper from '@plone/volto/components/manage/Widgets/FormFieldWrapper';
import { setBlockWidgetSelected } from '../actions';
import config from '@plone/volto/registry';
import { useLocation } from 'react-router-dom';

import './blocks_widget.css';

// Volto's major version tracks React's major version (Volto 18 shipped on
// React 18, Volto 17 on React 17, etc.), so React.version is used as a
// stand-in for the Volto version. @plone/volto/package.json is not a
// reliable source here: Volto may be resolved from npm or, in development,
// symlinked in from its checked-out source via mrs.developer, and the
// package.json path isn't guaranteed to be reachable in both cases. React
// is always a real, deduplicated dependency of the app instead.
const isReactVersionAtLeast18 =
  parseInt(React.version.split('.')[0], 10) >= 18;

/**
 * Keeps blocks and blocks_layout in sync and adds a default block if none are left, the input is never mutated.
 */
const normalizeBlocksData = (data, defaultBlockId) => {
  const blocks = data?.blocks ?? {};
  const items = (data?.blocks_layout?.items ?? []).filter((blockId) =>
    Boolean(blocks[blockId]),
  );

  if (items.length === 0) {
    return {
      blocks: {
        [defaultBlockId]: { '@type': config.settings.defaultBlockType },
      },
      blocks_layout: { items: [defaultBlockId] },
    };
  }

  return {
    blocks: pick(blocks, items),
    blocks_layout: { ...data.blocks_layout, items },
  };
};

/**
 * React 18: the blocks fields of the page share one Sidebar.
 *
 * Volto's SidebarPortal and BlocksForm look up #sidebar-properties and
 * #sidebar-order by id, so with a Sidebar per blocks field they always use the
 * first one, hidden while another field is selected. The first blocks field
 * that mounts renders the Sidebar, which follows the selected block by itself;
 * when that field unmounts (e.g. on a tab change) a mounted one takes over.
 */
const sharedSidebar = { owner: null, widgets: new Set() };

const useSharedSidebar = (id) => {
  const self = useRef({}).current;
  const [, rerender] = useReducer((n) => n + 1, 0);

  // Claimed while rendering, so that the Sidebar mounts together with the
  // first blocks field: BlocksForm portals its Order panel into
  // #sidebar-order right after mounting.
  if (sharedSidebar.owner === null) {
    sharedSidebar.owner = self;
  }

  useLayoutEffect(() => {
    self.id = id;
    // Takes the Sidebar over when no mounted field renders it: its owner
    // unmounted, or claimed it in a render that React discarded. Re-rendering
    // from a layout effect mounts it before BlocksForm portals into it.
    self.claim = () => {
      if (!sharedSidebar.widgets.has(sharedSidebar.owner)) {
        sharedSidebar.owner = self;
        rerender();
      }
    };
    sharedSidebar.widgets.add(self);
    self.claim();

    return () => {
      sharedSidebar.widgets.delete(self);
      if (sharedSidebar.owner === self) {
        sharedSidebar.owner = null;
        sharedSidebar.widgets.forEach((widget) => widget.claim());
      }
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return sharedSidebar.owner === self;
};

// Whether the selected blocks field is one of those on the page, so the
// shared Sidebar is shown as each field's own Sidebar was.
const isBlocksFieldOnPage = (fieldId) =>
  [...sharedSidebar.widgets].some((widget) => widget.id === fieldId);

const BlocksWidget = (props) => {
  const location = useLocation();
  const dispatch = useDispatch();

  const { value = {}, id, onChange, required } = props;
  const currentFieldSelected = useSelector(
    (state) => state.blocksWidgetSelected?.value,
  );
  const ownsSidebar = useSharedSidebar(id);
  const currentFieldSelectedRef = useRef(currentFieldSelected);
  useEffect(() => {
    // tieni la ref sempre aggiornata
    currentFieldSelectedRef.current = currentFieldSelected;
  }, [currentFieldSelected]);

  const widgetRef = useRef();
  //const intl = useIntl();

  const defaultBlockIdRef = useRef(uuid());
  const formValue = useMemo(
    () => normalizeBlocksData(value, defaultBlockIdRef.current),
    [value],
  );

  const [formKey, setFormKey] = useState(0);

  const onChangeBlocks = (data) => {
    const normalized = normalizeBlocksData(data, uuid());
    if (
      !isEqual(normalized.blocks_layout.items, data?.blocks_layout?.items ?? [])
    ) {
      setFormKey((k) => k + 1);
    }
    onChange(id, normalized);
  };

  const onFocusWidget = () => {
    if (currentFieldSelectedRef.current !== id) {
      dispatch(setBlockWidgetSelected(id));
    }
  };

  const onBlurWidget = () => {
    props.onBlur(id, value);
  };

  useEffect(() => {
    if (widgetRef) {
      const currentWidget = widgetRef.current;
      currentWidget.addEventListener('click', onFocusWidget);

      return () => {
        currentWidget.removeEventListener('click', onFocusWidget);
      };
    }
  }, [widgetRef]);
  return (
    <>
      <div className="blocks-widget" ref={widgetRef} onBlur={onBlurWidget}>
        <UIForm.Field inline id={id}>
          <FormFieldWrapper {...props}>
            <div className="blocks-widget-container">
              <Form
                key={`${id}-${formKey}`}
                formData={formValue}
                visual={true}
                hideActions
                onChangeFormData={onChangeBlocks}
                allowedBlocks={
                  props?.widgetOptions?.allowedBlocks ??
                  config.settings['volto-blocks-widget']?.allowedBlocks
                }
                showRestricted={
                  props.showRestricted ??
                  config.settings['volto-blocks-widget']?.showRestricted
                }
                isFormSelected={currentFieldSelected === id}
                pathname={location.pathname}
              />
            </div>
          </FormFieldWrapper>
        </UIForm.Field>
      </div>

      {isReactVersionAtLeast18 ? (
        <>
          {ownsSidebar &&
            createPortal(
              <div
                style={{
                  display: isBlocksFieldOnPage(currentFieldSelected)
                    ? 'block'
                    : 'none',
                }}
              >
                <Sidebar />
              </div>,
              document.getElementById('sidebar'),
            )}
        </>
      ) : (
        <Portal node={document.getElementById('sidebar')}>
          {currentFieldSelected === id && <Sidebar />}
        </Portal>
      )}
    </>
  );
};

export default BlocksWidget;
