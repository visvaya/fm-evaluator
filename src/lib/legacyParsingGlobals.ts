// The window bridges of the parsing and mapping modules, read by the import code.
import { smartHeaderMapper } from '../mapping/smartHeaderMapper';
import { formatInspector } from '../parsing/formatInspector';
import { schemaRegistry } from '../schema/schemaRegistry';

Object.assign(window, { formatInspector, schemaRegistry, smartHeaderMapper });
