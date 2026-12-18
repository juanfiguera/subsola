import type { LayerSpec } from './layers';

/**
 * Permit and closure feeds found in the December 2026 city survey that keep only open, active or
 * recent records, so each night not copied is lost for good. None of these cities is on the map.
 * Only fields with no person in them are requested; what is left out, and why, is in
 * docs/archive.md.
 */
export interface FeedCity {
  city: string;
  dataset: string;
  publisher: string;
  licence: string;
  layers: readonly LayerSpec[];
  /** What a row is keyed and sorted by, so consecutive nights diff line by line. */
  key: (row: Record<string, unknown>) => string;
  /** 0 is Sunday. Set for large feeds that aren't rolling: copied once a week, not every night. */
  weekday?: number;
}

const NOT_STATED = 'Not stated on the layer; check before publishing anything built on it';

const SLC_ENG = 'https://maps.slc.gov/server/rest/services/Public_Maps/EngROWPermits/MapServer';
// The four EngROWPermits layers share one schema. Left out: USER_app* (the applicant's name,
// address, phone and email) and the geocoder's own fields.
const SLC_ENG_FIELDS = [
  'USER_permitNumber',
  'USER_permitType',
  'USER_permiteStatus',
  'USER_workType',
  'USER_permitOpenDate',
  'USER_workBegDate',
  'USER_estComplDate',
  'USER_siteAddress',
  'USER_Linear',
  'USER_DescriptionOfWork',
] as const;
const slcEng = (id: number, layer: string): LayerSpec => ({
  layer,
  url: `${SLC_ENG}/${id}`,
  fields: SLC_ENG_FIELDS,
  company: 'USER_appBusiness',
  freeText: ['USER_DescriptionOfWork'],
});

const MIAMI_BEACH =
  'https://gis.miamibeachfl.gov/public/rest/services/gc/gc_LaneClosures/FeatureServer';
// Left out: created_user and last_edited_user, staff accounts.
const MIAMI_BEACH_FIELDS = [
  'USER_permit_number',
  'USER_status_desc',
  'USER_status',
  'USER_permit_type',
  'USER_work_class',
  'USER_application_date',
  'USER_issue_date',
  'USER_expiration_date',
  'USER_finaled_date',
  'USER_description',
  'USER_main_parcel_number',
  'USER_main_address_line_1',
  'USER_main_address_line_2',
  'USER_main_zone',
  'GlobalID',
] as const;

const TAMPA = 'https://arcgis.tampagov.net/arcgis/rest/services/Transportation';

export const FEED_CITIES: readonly FeedCity[] = [
  {
    city: 'las-vegas',
    dataset: 'offsite-permits',
    publisher: 'City of Las Vegas, Building and Safety (off-site permits)',
    licence: NOT_STATED,
    layers: [
      {
        layer: 'offsite',
        url: 'https://services1.arcgis.com/F1v0ufATbBQScMtY/arcgis/rest/services/CLV_BLDG_OFFSITE_ALLPERMITS/FeatureServer/0',
        // Left out: APNAME (a title the applicant types), COMMENTS (staff notes holding emails),
        // INSPECTOR and INSEPECTORLASTNAME (staff), DUEFEE.
        fields: [
          'APNO',
          'APKEY',
          'APTYPE',
          'WORKTYPE',
          'BLDGAPPLSTATUS',
          'ADDDTTM',
          'EXPDTTM',
          'EXPIRED',
          'INSP_RESULTED',
          'LOC',
          'AREAS',
        ],
        company: 'CONT_FULLNAME',
      },
    ],
    key: (row) => String(row.APNO),
  },
  {
    city: 'salt-lake-city',
    dataset: 'row-permits',
    publisher: 'Salt Lake City, Engineering Division (right-of-way permits)',
    licence: NOT_STATED,
    layers: [
      slcEng(0, 'small-cell'),
      slcEng(1, 'fiber'),
      slcEng(2, 'cable-phone'),
      slcEng(3, 'other'),
      {
        layer: 'active-engineering',
        url: 'https://maps.slc.gov/server/rest/services/Accela/Accela_Permits_v2/MapServer/0',
        fields: [
          'permitNumber',
          'permitType',
          'permiteStatus',
          'workType',
          'permitOpenDate',
          'workBegDate',
          'estComplDate',
          'siteAddress',
          'Linear',
          'DescriptionOfWork',
        ],
        company: 'appBusiness',
        freeText: ['DescriptionOfWork'],
      },
    ],
    key: (row) => `${String(row.layer)}\t${String(row.USER_permitNumber ?? row.permitNumber)}`,
  },
  {
    city: 'portland',
    dataset: 'row-uses',
    publisher: 'City of Portland, Bureau of Transportation (right-of-way coordination)',
    licence: NOT_STATED,
    layers: [
      {
        layer: 'row-uses',
        url: 'https://www.portlandmaps.com/arcgis/rest/services/Public/PBOT_ROW_Coordination/MapServer/4',
        fields: [
          'Identifier',
          'AmandaID',
          'Status',
          'Category_Public',
          'SubCategory',
          'Description_Public',
          'StartDate',
          'EndDate',
          'Days',
          'SideOfStreet',
          'StreetName',
          'FromStreet',
          'ToStreet',
          'ProjectID',
          'StreetsClosed',
          'LanesClosed',
          'SidewalkClosure',
          'BikeLaneClosure',
        ],
        freeText: ['Description_Public'],
      },
    ],
    key: (row) => String(row.Identifier),
  },
  {
    city: 'louisville',
    dataset: 'row-construction-permits',
    publisher: 'Louisville Metro Public Works (right-of-way construction permits)',
    licence: 'Open Data Commons Public Domain Dedication and License (PDDL)',
    layers: [
      {
        layer: 'row-construction',
        url: 'https://services1.arcgis.com/79kfd2K6fskCAkyg/arcgis/rest/services/Louisville_KY_ROW_Construction_Permits_new/FeatureServer/0',
        fields: [
          'PERMIT_NO',
          'WORK_TYPE',
          'FROM_DATE',
          'TO_DATE',
          'WORK_DESCRIPTION',
          'STREET_ADDRESS',
          'ZIP',
        ],
        company: 'APPLICANT_NAME',
        freeText: ['WORK_DESCRIPTION'],
      },
    ],
    key: (row) => String(row.PERMIT_NO),
  },
  {
    // Not rolling: every permit since 2015 and every inspection since 2016. The permit layer
    // stopped refreshing on 2026-09-18, so a weekly copy guards against it going away.
    city: 'tampa',
    dataset: 'row-permits',
    publisher: 'City of Tampa, Mobility Department (right-of-way permits and inspections)',
    licence: NOT_STATED,
    weekday: 0,
    layers: [
      {
        layer: 'permits',
        url: `${TAMPA}/ROWPermits/FeatureServer/0`,
        // Left out: APPNAME (a title the applicant types), PROJMANAGER, CLAIMEDBY and LASTEDITOR
        // (staff).
        fields: [
          'ID',
          'RECORDID',
          'APPTYPE',
          'APPLICATIONSTATUS',
          'PERMITACTIVESTAT',
          'FILEDATE',
          'ISSUEDDATE',
          'ISSUED',
          'STARTDATE',
          'ENDDATE',
          'DESCRIPTION',
          'LOCATION',
          'LOCATIONINDEX',
          'PRIMARYLOC',
          'NEIGHBORHOOD',
          'COUNCILDISTRICT',
          'REFRESHDATE',
        ],
        freeText: ['DESCRIPTION'],
      },
      {
        layer: 'inspections',
        url: `${TAMPA}/RightOfWayInspections/FeatureServer/0`,
        // Left out: APPLICATIONNAME, PROJECTMANAGER, CLAIMEDBY and INSPECTOR, as above.
        fields: [
          'Id',
          'RECORDID',
          'APPLIICATIONTYPE',
          'APPLCATIONSTATUS',
          'PERMITACTIVESTATUS',
          'FILEDATE',
          'ISSUEDDATE',
          'STARTTIME',
          'ENDDATE',
          'DESCRIPTIONWORK',
          'INSPECTIONTYPE',
          'INSPECTIONSTATUS',
          'SCHEDULEDDATE',
          'LOCATION',
          'LOCATIONINDEX',
          'PRIMARYLOCATION',
          'CENTERLINEID',
          'NEIGHBORHOOD',
          'REFRESHDATE',
        ],
        freeText: ['DESCRIPTIONWORK'],
      },
    ],
    // A permit has one row per location.
    key: (row) => `${String(row.layer)}\t${String(row.RECORDID)}\t${String(row.ID ?? row.Id)}`,
  },
  {
    city: 'miami-beach',
    dataset: 'lane-closures',
    publisher: 'City of Miami Beach, Public Works (right-of-way lane closures)',
    licence: NOT_STATED,
    layers: [
      {
        layer: 'active',
        url: `${MIAMI_BEACH}/0`,
        fields: MIAMI_BEACH_FIELDS,
        freeText: ['USER_description'],
      },
      {
        layer: 'expired',
        url: `${MIAMI_BEACH}/1`,
        fields: MIAMI_BEACH_FIELDS,
        freeText: ['USER_description'],
      },
    ],
    // A permit closes several stretches of street, one row each.
    key: (row) =>
      `${String(row.layer)}\t${String(row.USER_permit_number)}\t${String(row.GlobalID)}`,
  },
  {
    city: 'miami-dade',
    dataset: 'mot-permits',
    publisher: 'Miami-Dade County, Department of Transportation and Public Works (MOT permits)',
    licence: NOT_STATED,
    layers: [
      {
        layer: 'mot',
        url: 'https://services.arcgis.com/8Pc9XBTAsYuxx9Ny/arcgis/rest/services/DTPW_MOTPermits/FeatureServer/0',
        fields: [
          'Permit_Number',
          'Permit_Issue_Date',
          'Road_Closure_Start_Date',
          'Road_Closure_End_Date',
          'Scope_of_Work',
          'GlobalId',
        ],
        company: 'Contractor_Applicant_Name',
        freeText: ['Scope_of_Work'],
      },
    ],
    key: (row) => `${String(row.Permit_Number)}\t${String(row.GlobalId)}`,
  },
  {
    city: 'oklahoma-city',
    dataset: 'work-zones',
    publisher: 'City of Oklahoma City, Public Works (work zones)',
    licence: NOT_STATED,
    layers: [
      {
        layer: 'work-zones',
        url: 'https://utility.arcgis.com/usrsvcs/servers/ead80c5e4e4e4c719359217f704a0c4c/rest/services/OpenData/Transportation/FeatureServer/5',
        fields: [
          'workzonenumber',
          'Worktype',
          'Startdate',
          'Enddate',
          'Worklocation',
          'Northbound',
          'Southbound',
          'Eastbound',
          'Westbound',
          'Roadclosure',
          'LaneClosure',
          'SideWalkClosure',
          'RightOfWayWork',
        ],
      },
    ],
    key: (row) => `${String(row.workzonenumber)}\t${String(row.Worklocation)}`,
  },
  {
    city: 'memphis',
    dataset: 'road-closures',
    publisher: 'City of Memphis (public road closures)',
    licence: NOT_STATED,
    layers: [
      {
        layer: 'closures',
        url: 'https://services2.arcgis.com/saWmpKJIUAjyyNVc/arcgis/rest/services/RoadClosures_public_7ffad31c6f54414e893349180cb71ae1/FeatureServer/1',
        fields: [
          'globalid',
          'street',
          'direction',
          'reason',
          'laneimpact',
          'description',
          'altroute',
          'starttime',
          'endtime',
          'created_date',
          'last_edited_date',
        ],
        freeText: ['description'],
      },
    ],
    key: (row) => String(row.globalid),
  },
];
