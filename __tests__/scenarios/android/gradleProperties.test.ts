import type { PropertiesItem } from '@expo/config-plugins/build/android/Properties';
import { enableGradleProperty } from '../../../plugin/src/utils/android';

describe('android scenarios — enableGradleProperty', () => {
  it('appends customerio_location_enabled=true when the property is missing', () => {
    expect(enableGradleProperty([], 'customerio_location_enabled')).toMatchInlineSnapshot(`
      [
        {
          "key": "customerio_location_enabled",
          "type": "property",
          "value": "true",
        },
      ]
    `);
  });

  it('updates the existing customerio_location_enabled value to "true" when already present', () => {
    const items: PropertiesItem[] = [
      { type: 'property', key: 'customerio_location_enabled', value: 'false' },
    ];
    expect(enableGradleProperty(items, 'customerio_location_enabled')).toMatchInlineSnapshot(`
      [
        {
          "key": "customerio_location_enabled",
          "type": "property",
          "value": "true",
        },
      ]
    `);
  });

  it('is idempotent', () => {
    const once = enableGradleProperty([], 'customerio_location_enabled');
    const twice = enableGradleProperty(
      JSON.parse(JSON.stringify(once)) as PropertiesItem[],
      'customerio_location_enabled'
    );
    expect(twice).toEqual(once);
  });
});
