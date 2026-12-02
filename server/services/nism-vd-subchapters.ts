/**
 * Auto-generated from official NISM-Series-V-D MF-SIF Distributors Workbook (Version September 2026 Final)
 * Contains Preamble (0.1-0.3) and 172 Subchapters across Chapters 1-22 (175 micro-video units).
 */
export interface NismSubchapterVideoItem {
  code: string;
  subchapterNumber: number;
  title: string;
  pageRange: string;
  videoUrl: string;
  youtubeVideoId?: string;
  youtubeStartSec?: number;
  youtubeUrl?: string;
  durationSeconds: number;
  subTopics: string[];
  keyPoints: string[];
  formulas: string[];
}

export interface NismVdSubchapterCatalog {
  workbookTitle: string;
  workbookVersion: string;
  effectiveFrom: string;
  totalChapters: number;
  totalSubchapters: number;
  totalVideos: number;
  preamble: {
    chapterNumber: number;
    title: string;
    moduleNumber: number;
    moduleTitle: string;
    weightage: string;
    overview: string;
    subchapters: NismSubchapterVideoItem[];
  };
  chapters: Array<{
    chapterNumber: number;
    moduleNumber: number;
    moduleTitle: string;
    title: string;
    weightageMarks: number;
    subchapters: NismSubchapterVideoItem[];
  }>;
}

export const NISM_VD_SUBCHAPTERS_DATA: NismVdSubchapterCatalog = {
  "workbookTitle": "NISM-Series-V-D: Mutual Fund \u2013 Specialized Investment Fund (MF-SIF) Distributors Certification Examination",
  "workbookVersion": "September 2026",
  "effectiveFrom": "November 26, 2026",
  "totalChapters": 22,
  "totalSubchapters": 172,
  "totalVideos": 175,
  "preamble": {
    "chapterNumber": 0,
    "title": "Preamble: Workbook Scope, Exam Pattern & Syllabus Blueprint",
    "moduleNumber": 0,
    "moduleTitle": "Preamble & Exam Blueprint",
    "weightage": "150 Marks Total \u2022 60% Passing",
    "overview": "Official NISM-Series-V-D (September 2026 Workbook, effective November 26, 2026) preamble covering consolidated V-A/VIII/IV syllabus, 150-question 3-hour exam rules, 10% negative marking, and chapter weightages.",
    "subchapters": [
      {
        "code": "0.1",
        "subchapterNumber": 1,
        "title": "Workbook Scope, Consolidated Modules & Effective Date",
        "pageRange": "Pages 1\u20135",
        "videoUrl": "/videos/nism-vd/ch00_sub0_1.mp4",
        "durationSeconds": 69,
        "subTopics": [
          "September 2026 Workbook Governance",
          "Consolidated V-A, VIII & IV Modules",
          "MF-SIF Distributor Applicability"
        ],
        "keyPoints": [
          "Workbook Version: September 2026 (Official NISM-Series-V-D: Mutual Fund \u2013 Specialized Investment Fund Distributors Certification Examination).",
          "Effective Date: Refer to this September 2026 workbook when appearing for the Series V-D examination on or after November 26, 2026.",
          "Consolidated Coverage: Integrates content from NISM-Series-V-A (Mutual Fund Distributors), NISM-Series-VIII (Equity Derivatives), and NISM-Series-IV (Interest Rate Derivatives).",
          "Target Audience: Individual MF & SIF distributors, employees of SIF distribution organizations, and AMC sales & distribution personnel.",
          "Regulatory Alignment: Incorporates updated SEBI Mutual Funds Regulations, SIF frameworks, and AMFI operational guidelines."
        ],
        "formulas": []
      },
      {
        "code": "0.2",
        "subchapterNumber": 2,
        "title": "Examination Objectives, Format & Passing Rules",
        "pageRange": "Pages 6\u20137",
        "videoUrl": "/videos/nism-vd/ch00_sub0_2.mp4",
        "durationSeconds": 65,
        "subTopics": [
          "150 MCQ Structure & 180-Minute Duration",
          "60% Passing Threshold & Negative Marking",
          "Spreadsheet Support at Test Centres"
        ],
        "keyPoints": [
          "Total Questions & Marks: 150 multiple-choice questions of 1 mark each (150 total marks) completed in 3 hours (180 minutes).",
          "Passing Score: 60 percent, which equals 90 marks out of 150 total marks.",
          "Negative Marking: 10 percent of the marks assigned to a question (0.10 mark deduction per wrong answer).",
          "Test Centre Tools: Workstations are equipped with Microsoft Excel or LibreOffice for computing numericals.",
          "Assessment Objective: Evaluates regulatory knowledge, suitability standards, derivatives hedging, and interest-rate math."
        ],
        "formulas": [
          "Passing Score = 60% = 90 / 150 Marks  |  Wrong Answer Penalty = \u22120.10 Mark"
        ]
      },
      {
        "code": "0.3",
        "subchapterNumber": 3,
        "title": "Syllabus Weightage Blueprint Across All 22 Chapters",
        "pageRange": "Pages 15\u201316",
        "videoUrl": "/videos/nism-vd/ch00_sub0_3.mp4",
        "durationSeconds": 91,
        "subTopics": [
          "Module 1: Mutual Fund Distributors (68 Marks)",
          "Module 2: Equity Derivatives (52 Marks)",
          "Module 3: Interest Rate Derivatives (30 Marks)"
        ],
        "keyPoints": [
          "Module 1 (Chapters 1\u201312): Mutual Fund Distributors \u2014 68 Marks total (~45.3% weightage), led by Ch. 9 Investor Services (10) & Ch. 12 Scheme Selection (10).",
          "Module 2 (Chapters 13\u201317): Equity Derivatives \u2014 52 Marks total (~34.7% weightage), led by Ch. 15 Forwards & Futures (15) & Ch. 16 Options (13).",
          "Module 3 (Chapters 18\u201322): Interest Rate Derivatives \u2014 30 Marks total (~20.0% weightage), led by Ch. 20 Exchange Traded IRFs (10).",
          "Appendices 1\u20134: Includes Fourth Schedule of SEBI (Mutual Funds) Regulations, 2026, AMFI Code of Ethics, and AMFI Code of Conduct for Intermediaries.",
          "High-Yield Strategy: Prioritize Ch. 9, 12, 13, 15, 16, and 20 which together contribute 68 out of 150 exam marks."
        ],
        "formulas": [
          "Total Exam Marks = 68 (Mod 1: MF) + 52 (Mod 2: Eq Deriv) + 30 (Mod 3: IRD) = 150 Marks"
        ]
      }
    ]
  },
  "chapters": [
    {
      "chapterNumber": 1,
      "moduleNumber": 1,
      "moduleTitle": "Module 1: Mutual Fund Distributors",
      "title": "Investment Landscape",
      "weightageMarks": 5,
      "subchapters": [
        {
          "code": "1.1",
          "subchapterNumber": 1,
          "title": "Investors and their Financial Goals",
          "pageRange": "Pages 17\u201321",
          "videoUrl": "/videos/nism-vd/ch01_sub1_1.mp4",
          "durationSeconds": 49,
          "subTopics": [
            "Financial Goals",
            "Short term needs versus Long Term Goals",
            "Financial Goals, Time Horizon for their achievement and Inflation",
            "The Pool Approach"
          ],
          "keyPoints": [
            "The investor\u2019s needs are not even discussed, and probably not even considered important.",
            "The discussion of investments must start with \u201cwhy\u201d \u2013 the purpose of investment.",
            "Goals The above are some examples of common situations we see regularly in our own life or the lives of people around us.",
            "In the investment world, the requirements of these four are known as financial objectives.",
            "When we assign amounts and timelines to these objectives, we convert these into financial goals."
          ],
          "formulas": []
        },
        {
          "code": "1.2",
          "subchapterNumber": 2,
          "title": "Savings or Investments?",
          "pageRange": "Pages 21\u201323",
          "videoUrl": "/videos/nism-vd/ch01_sub1_2.mp4",
          "durationSeconds": 45,
          "subTopics": [
            "Factors to evaluate investments"
          ],
          "keyPoints": [
            "Before taking a look at various investment options available for an investor, some important questions need to be tackled.",
            "Such clarification is warranted since many individuals use the two terms interchangeably.",
            "The word \u201csaving\u201d originates from the same root as \u201csafe\u201d.",
            "Whereas, when one invests money, the primary objective typically is to earn profits.",
            "The important point to note here is that there is a trade-off between risk and return."
          ],
          "formulas": []
        },
        {
          "code": "1.3",
          "subchapterNumber": 3,
          "title": "Different Asset Classes",
          "pageRange": "Pages 23\u201327",
          "videoUrl": "/videos/nism-vd/ch01_sub1_3.mp4",
          "durationSeconds": 47,
          "subTopics": [
            "Real Estate",
            "Commodities",
            "Fixed Income"
          ],
          "keyPoints": [
            "Various investment avenues can be grouped in various categories, called asset classes.",
            "An asset class is a grouping of investments that exhibit similar characteristics.",
            "There are four broad asset categories or asset classes, and then there are various subcategories, within each of these.",
            "The four broad categories \u2014 Real estate, Commodities, Equity and Fixed income.",
            "Estate Real estate is considered as one of the important among all the asset classes."
          ],
          "formulas": []
        },
        {
          "code": "1.4",
          "subchapterNumber": 4,
          "title": "Investment Risks",
          "pageRange": "Pages 27\u201331",
          "videoUrl": "/videos/nism-vd/ch01_sub1_4.mp4",
          "durationSeconds": 61,
          "subTopics": [
            "Inflation Risk",
            "Liquidity Risk",
            "Credit Risk",
            "Market Risk and Price Risk"
          ],
          "keyPoints": [
            "To obtain a better understanding of the investment avenues, it is essential to understand the different types of risks involved.",
            "Risk Inflation or price inflation is the general rise in the prices of various commodities, products, and services that we consume.",
            "If this is not properly accounted for in the investment plan, one may fall short of the target when the need arises.",
            "One may also look at the impact of inflation in a nother way.",
            "If one could buy 100 units of something with Rs. 10,000 today, assuming inflation of 8 percent p.a., one would be able to buy only 68 units of the same thing after 5 years, and only 46 units after 10 years."
          ],
          "formulas": []
        },
        {
          "code": "1.5",
          "subchapterNumber": 5,
          "title": "Risk Measures and Management Strategies",
          "pageRange": "Pages 31\u201332",
          "videoUrl": "/videos/nism-vd/ch01_sub1_5.mp4",
          "durationSeconds": 56,
          "subTopics": [],
          "keyPoints": [
            "Many of the risks cannot be eliminated, and the investor must take some of those, in order to earn decent returns on one\u2019s investment portfolio.",
            "One may consider the following strategies for management of the investment risks: \u2022 Avoid One may avoid certain investment products if one does not want to take the respective risk.",
            "Many experts recommend that one should avoid the investment avenues that one does not understand.",
            "In such a case, one may sell the short maturity bonds and invest in long maturity bonds.",
            "If the interest rates move down, the investor\u2019s judgment would be rewarded handsomely."
          ],
          "formulas": []
        },
        {
          "code": "1.6",
          "subchapterNumber": 6,
          "title": "Behavioural Biases in Investment Decision Making",
          "pageRange": "Pages 32\u201334",
          "videoUrl": "/videos/nism-vd/ch01_sub1_6.mp4",
          "durationSeconds": 51,
          "subTopics": [],
          "keyPoints": [
            "Before discussing asset allocation, it is important to take a detour and discuss behavioural biases in investment decision making.",
            "This is also one of the risks the investors must understand.",
            "In the investing world, this means that enough research is not undertaken for evaluating investment options.",
            "This leads to missing out on critical information, especially pertaining to various investment risks.",
            "This is the tendency to look for additional information that confirms their already held beliefs or views."
          ],
          "formulas": []
        },
        {
          "code": "1.7",
          "subchapterNumber": 7,
          "title": "Risk Profiling",
          "pageRange": "Pages 34\u201335",
          "videoUrl": "/videos/nism-vd/ch01_sub1_7.mp4",
          "durationSeconds": 58,
          "subTopics": [],
          "keyPoints": [
            "The risk profilers try to ascertain the risk appetite of the investor so that one does not sell mutual fund schemes that carry a higher risk than what the investor can handle.",
            "The ability to take risk refers to the financial ability, and the investment horizon, whereas the willingness is linked to the psychological capacity to handle risk.",
            "The distributor has to evaluate these three, and strike a balance between them, whenever there is a conflict.",
            "There are various approaches to creating the risk profile of the investor.",
            "The distributor is free to choose or design one\u2019s own method or tools for risk profiling, based on the brief discussion mentioned above."
          ],
          "formulas": []
        },
        {
          "code": "1.8",
          "subchapterNumber": 8,
          "title": "Understanding Asset Allocation",
          "pageRange": "Pages 35\u201337",
          "videoUrl": "/videos/nism-vd/ch01_sub1_8.mp4",
          "durationSeconds": 53,
          "subTopics": [],
          "keyPoints": [
            "The basic meaning of asset allocation is to allocate an investor\u2019s money across asset categories in order to achieve some objective.",
            "In reality, most inves tors\u2019 portfolios would have the money allocated across various asset categories.",
            "Asset Allocation is a process of allocating money across various asset categories in line with a stated objective.",
            "First, it is a \u201cprocess\u201d, which always involves several steps, and those steps should not be ignored or skipped.",
            "Second, the whole idea behind asset allocation is to achieve some objective."
          ],
          "formulas": []
        },
        {
          "code": "1.9",
          "subchapterNumber": 9,
          "title": "Do-it-yourself versus Taking Professional Help",
          "pageRange": "Pages 37\u201340",
          "videoUrl": "/videos/nism-vd/ch01_sub1_9.mp4",
          "durationSeconds": 53,
          "subTopics": [],
          "keyPoints": [
            "That would involve finding the right investments and carrying out the related research and administration work.",
            "The other option is to outsource the entire job to a professional or a company engaged in such a business.",
            "A mutual fund is that second option \u2013 it is managed by a team of professionals, known as the asset management company.",
            "By choosing to invest through mutual funds, one is not investing in alternative investment options, but only changing the way of investing money.",
            "The entire job of investing is outsourced to a professional firm."
          ],
          "formulas": []
        }
      ]
    },
    {
      "chapterNumber": 2,
      "moduleNumber": 1,
      "moduleTitle": "Module 1: Mutual Fund Distributors",
      "title": "Concept And Role Of A Mutual Fund",
      "weightageMarks": 4,
      "subchapters": [
        {
          "code": "2.1",
          "subchapterNumber": 1,
          "title": "Concept of a Mutual Fund",
          "pageRange": "Pages 40\u201349",
          "videoUrl": "/videos/nism-vd/ch02_sub2_1.mp4",
          "durationSeconds": 43,
          "subTopics": [
            "Role of Mutual Funds",
            "Investment Objectives of Mutual Funds",
            "Investment Policy of Mutual Funds",
            "Important Concepts in Mutual Funds Units"
          ],
          "keyPoints": [
            "A mutual fund is a professionally managed investment vehicle.",
            "Practically, one does not invest in mutual fund but invest through mutual funds.",
            "While that is fine for the purpose of discussions, technically it is not correct.",
            "As a mutual fund distributor, it is critical to understand the difference between the two concepts.",
            "The technically correct way would be to say \u201cinvesting through mutual funds\u201d."
          ],
          "formulas": []
        },
        {
          "code": "2.2",
          "subchapterNumber": 2,
          "title": "Classification of Mutual Funds",
          "pageRange": "Pages 49\u201364",
          "videoUrl": "/videos/nism-vd/ch02_sub2_2.mp4",
          "durationSeconds": 44,
          "subTopics": [
            "By the structure of the fund",
            "By the management of the portfolio",
            "By the investment universe",
            "Mutual fund scheme categorization and SEBI regulation 10"
          ],
          "keyPoints": [
            "Mutual funds can be classified in multiple ways.",
            "Funds can be classified based on the investment objective, as discussed earlier.",
            "We have different types of mutual fund schemes-growth funds, income funds, and liquid funds.",
            "The names of the categories suggest the investment objectives of the schemes.",
            "The other ways in which the mutual funds can be classified have been discuss ed below."
          ],
          "formulas": []
        },
        {
          "code": "2.3",
          "subchapterNumber": 3,
          "title": "Growth of the Mutual Fund industry in India",
          "pageRange": "Pages 64\u201367",
          "videoUrl": "/videos/nism-vd/ch02_sub2_3.mp4",
          "durationSeconds": 65,
          "subTopics": [],
          "keyPoints": [
            "Mutual funds have become popular among the investors in India.",
            "At the same time, the growth of the Indian mutual fund 16 Source: AMFI website industry has been stupendous in comparison to the world.",
            "The Indian mutual fund industry\u2019s share has gone up from 0.33 percent in 2008 to 0.60 percent in 201 8. Another major development is the rising popularity of SIPs.",
            "The SIP contribution has grown phenomenally from Rs. 8,055 crores in March 2019 to Rs. 32,087 crores in March 2026.",
            "SIP assets stood at Rs 15.11 lakh crore in March 2026."
          ],
          "formulas": []
        }
      ]
    },
    {
      "chapterNumber": 3,
      "moduleNumber": 1,
      "moduleTitle": "Module 1: Mutual Fund Distributors",
      "title": "Legal Structure Of Mutual Funds In India",
      "weightageMarks": 3,
      "subchapters": [
        {
          "code": "3.1",
          "subchapterNumber": 1,
          "title": "Structure of Mutual Funds in India",
          "pageRange": "Pages 67\u201368",
          "videoUrl": "/videos/nism-vd/ch03_sub3_1.mp4",
          "durationSeconds": 58,
          "subTopics": [],
          "keyPoints": [
            "SEBI has stipulated the legal structure under which mutual funds in India need to be constituted.",
            "The structure, which has inherent checks and bal ances to protect the interests of the investors, can be briefly described as follows: \u2022 Mutual funds are constituted as Trusts.",
            "The beneficiaries, in the case of a mutual fund trust, are the investors who invest in various schemes of the mutual fund, called unit-holders.",
            "SEBI has laid down various clauses that need to be part of the Trust Deed.",
            "Therefore, the role of protecting the interests of the beneficiaries (investors / unit-holders) is that of the Trustees."
          ],
          "formulas": []
        },
        {
          "code": "3.2",
          "subchapterNumber": 2,
          "title": "Key Constituents of a Mutual Fund",
          "pageRange": "Pages 68\u201372",
          "videoUrl": "/videos/nism-vd/ch03_sub3_2.mp4",
          "durationSeconds": 52,
          "subTopics": [
            "Board of Directors of the Trustee Company of a Mutual Fund",
            "Mutual Fund Trust",
            "Asset Management Company"
          ],
          "keyPoints": [
            "The application to SEBI for registration of a mutual fund is made by the sponsor(s).",
            "Thereafter, the sponsor invests in the capital of the AMC.",
            "Regulation 11 of the SEBI Mutual Funds Regulations 2026 stipulates the eligibility criteria of the appointment of the trustees of a mutual fund.",
            "Prior approval of SEBI needs to be taken before a person is appointed as Trustee.",
            "SEBI expects Trustees to perform a key role in ensuring legal compliances and protecting the interest of investors."
          ],
          "formulas": []
        },
        {
          "code": "3.3",
          "subchapterNumber": 3,
          "title": "Organization Structure of Asset Management Company",
          "pageRange": "Pages 72\u201374",
          "videoUrl": "/videos/nism-vd/ch03_sub3_3.mp4",
          "durationSeconds": 48,
          "subTopics": [
            "Compliance Function",
            "Fund management",
            "Operations and customer services team",
            "Sales and Marketing Team"
          ],
          "keyPoints": [
            "Individual AMCs may have some differences in the structure.",
            "Function Compliance Officer needs to ensure all the legal compliances.",
            "To ensure independence, the Compliance Officer reports directly to the head of the AMC.",
            "The Compliance Officer works closely with the Trustees on various compliance and regulatory issues.",
            "It is the responsibility of the compliance officer to report any issue of non-compliance directly and immediately to the trustees."
          ],
          "formulas": []
        },
        {
          "code": "3.4",
          "subchapterNumber": 4,
          "title": "Role and Support function of Service Providers",
          "pageRange": "Pages 74\u201378",
          "videoUrl": "/videos/nism-vd/ch03_sub3_4.mp4",
          "durationSeconds": 53,
          "subTopics": [
            "Fund Accountant",
            "Registrars and Transfer Agents",
            "Distributors",
            "Collecting Bankers/Payment Aggregators"
          ],
          "keyPoints": [
            "Accountant The fund accountant performs the role of calculating the NAV, by collecting information about the assets and liabilities of each scheme.",
            "The AMC can either handle this activity in-house or engage a service provider.",
            "There is no need for registration with SEBI to perform this function.",
            "Transfer Agents The Registrars and Transfer Agents (RTAs) maintain investor records.",
            "Their offices in various centers serve as Investor Service Centers (ISCs), which perform a useful role in handling the documentation of investors."
          ],
          "formulas": []
        },
        {
          "code": "3.5",
          "subchapterNumber": 5,
          "title": "Role and Function of AMFI",
          "pageRange": "Pages 78\u201381",
          "videoUrl": "/videos/nism-vd/ch03_sub3_5.mp4",
          "durationSeconds": 64,
          "subTopics": [],
          "keyPoints": [
            "The objective s of AMFI are: To define and maintain high professional and ethical standards in all areas of operation of the mutual fund industry.",
            "A major role of AMFI involves the registration of mutual fund distributors, by allotting them AMFI Registration Number (ARN), which is mandatory for becoming a mutual fund distributor.",
            "Periodically, AMFI also issues various circulars recommending best practices for the asset management companies, as well as the distributors.",
            "An important point to note here is that AMFI is neither a regulatory body nor a Self-Regulatory Organisation (SRO).",
            "Self-Regulatory Organisation (SRO) of Asset Management Companies ( AMCs ) in India c."
          ],
          "formulas": []
        }
      ]
    },
    {
      "chapterNumber": 4,
      "moduleNumber": 1,
      "moduleTitle": "Module 1: Mutual Fund Distributors",
      "title": "Legal And Regulatory Framework",
      "weightageMarks": 7,
      "subchapters": [
        {
          "code": "4.1",
          "subchapterNumber": 1,
          "title": "Role of Regulators in India",
          "pageRange": "Page 81",
          "videoUrl": "/videos/nism-vd/ch04_sub4_1.mp4",
          "durationSeconds": 46,
          "subTopics": [],
          "keyPoints": [
            "These regulators come under the purview of the Ministry of Finance.",
            "Reserve Bank of India (RBI) that regulates the banking system, as well as money markets.",
            "Securities and Exchange Board of India (SEBI) that regulates the securities markets.",
            "Insurance Regulatory and Development Authority of India (IRDAI) that regulates the insurance market.",
            "Pension Fund Regulatory and Development Authority of India (PFRDA) that regulates the pension market."
          ],
          "formulas": []
        },
        {
          "code": "4.2",
          "subchapterNumber": 2,
          "title": "Role of Securities and Exchange Board of India",
          "pageRange": "Pages 81\u201397",
          "videoUrl": "/videos/nism-vd/ch04_sub4_2.mp4",
          "durationSeconds": 64,
          "subTopics": [
            "Regulatory reforms by SEBI",
            "Mutual Funds Regulations",
            "Investment restrictions for mutual fund schemes",
            "SEBI Advertisement Code for Mutual Funds"
          ],
          "keyPoints": [
            "As mentioned earlier, securities markets in India are regulated by the Securities and Exchange Board of India (SEBI).",
            "It regulates, among other entities, mutual funds, depositories, custodians, registrars and transfer agents (RTAs) and credit rating agencies in the country.",
            "The term \u2018securities\u2019 means financial instruments that are transferable and tradeable in the secondary market.",
            "It is defined in Section 2(h) of Securities Contracts (Regulation) Act, 1956.",
            "In all the cases, the objective has always remained to protect the interests of the mutual fund investors, and to empower investors to take informed investment decisions."
          ],
          "formulas": []
        },
        {
          "code": "4.3",
          "subchapterNumber": 3,
          "title": "Due Diligence Process by AMCs for Distributors of Mutual Funds",
          "pageRange": "Pages 97\u201398",
          "videoUrl": "/videos/nism-vd/ch04_sub4_3.mp4",
          "durationSeconds": 60,
          "subTopics": [],
          "keyPoints": [
            "Asset Management Companies and the Mutual Funds are regulated by SEBI through the SEBI (Mutual Funds) Regulations,2026. The AMCs are vested with the responsibility of regulating the practices of the distributors.",
            "As part of that process, the AMCs are required to conduct due diligence on their distributors.",
            "AMFI often coordinates a common, unified due diligence process for qualifying MFDs to avoid duplication.",
            "SEBI has issued a circular regarding the process for carrying out such an exercise.",
            "This has been discussed in section 6.2 in Chapter 6 in detail."
          ],
          "formulas": []
        },
        {
          "code": "4.4",
          "subchapterNumber": 4,
          "title": "Investor Grievance Redress Mechanism",
          "pageRange": "Pages 98\u201399",
          "videoUrl": "/videos/nism-vd/ch04_sub4_4.mp4",
          "durationSeconds": 65,
          "subTopics": [],
          "keyPoints": [
            "If the issue is not redressed, even after taking it up at senior levels in the AMC, then the investor can write to SEBI with the complaint details.",
            "The asset management company shall redress investor grievances promptly but not later than twenty-one calendar days from the date of receipt of the grievance and in such manner as may be specified by the Board.",
            "SEBI Complaint Redress System SEBI Complaint Redress System (SCORES) is a web-based centralized grievance redress system of SEBI.",
            "This system enables the market intermediaries and listed companies to receive complaints from investors, redress such complaints and report redressal.",
            "All the activities starting from a lodging of a complaint till its closure by SEBI is online and works in an automated environment."
          ],
          "formulas": []
        },
        {
          "code": "4.5",
          "subchapterNumber": 5,
          "title": "AMFI Code of Conduct for Intermediaries",
          "pageRange": "Pages 99\u2013102",
          "videoUrl": "/videos/nism-vd/ch04_sub4_5.mp4",
          "durationSeconds": 70,
          "subTopics": [
            "AMFI Code of Ethics (ACE)",
            "AMFI\u2019s Code of Conduct for Intermediaries of Mutual Funds"
          ],
          "keyPoints": [
            "The AMFI Code of Ethics (ACE) sets out the standards of good practices to be followed by the Asset Management Companies in their operations and in their dealings with investors, intermediaries and the public.",
            "SEBI (Mutual Funds) Regulation, 2026 requires all Asset Management Companies and Trustees to abide by the Code of Conduct as specified in the Fourth Schedule to the Regulation.",
            "The AMFI Code has been drawn up to supplement that schedule, to encourage standards higher than those prescribed by the Regulations for the benefit of investors in the mutual fund industry.",
            "While the SEBI Code of Conduct lays down broad principles, the AMFI Code of Ethics (ACE) sets standards that are more explicit for AMCs and Trustees.",
            "The intermediary has a right of appeal to AMFI."
          ],
          "formulas": []
        }
      ]
    },
    {
      "chapterNumber": 5,
      "moduleNumber": 1,
      "moduleTitle": "Module 1: Mutual Fund Distributors",
      "title": "Scheme Related Information",
      "weightageMarks": 7,
      "subchapters": [
        {
          "code": "5.1",
          "subchapterNumber": 1,
          "title": "Mandatory Documents",
          "pageRange": "Pages 102\u2013119",
          "videoUrl": "/videos/nism-vd/ch05_sub5_1.mp4",
          "durationSeconds": 66,
          "subTopics": [
            "Scheme Information Document",
            "Statement of Additional Information",
            "Key Information Memorandum",
            "Updation of Scheme Documents \u2014 Regulatory provisions"
          ],
          "keyPoints": [
            "Please read all scheme related documents before investing.\u201d These lines are mentioned in all mutual fund related communications.",
            "Scheme related documents can be used for making an informed investment decision.",
            "The suitability of a mutual fund scheme to an investor depends upon the features of the scheme and matching it to the needs of the investor from the investment.",
            "Investors need to note that their investments are governed by the principle of caveat emptor i.e., let the buyer beware.",
            "In fact, since this is a contractual arrangement, the person signing the application form has legally accepted the terms of the offer."
          ],
          "formulas": [
            "Current Value of Investment = Unit Balance in Investor Account \u00d7 Current NAV",
            "TER = Base Expense Ratio (BER) + Brokerage & Transaction Costs + Statutory Levies"
          ]
        },
        {
          "code": "5.2",
          "subchapterNumber": 2,
          "title": "Non-Mandatory Disclosures",
          "pageRange": "Pages 119\u2013122",
          "videoUrl": "/videos/nism-vd/ch05_sub5_2.mp4",
          "durationSeconds": 66,
          "subTopics": [],
          "keyPoints": [
            "Fund Factsheet One of the most popular documents from the mutual fund is the monthly Fund Factsheet.",
            "Investors, fund distributors, fund rating agencies, research analysts, media and others access information about the various schemes of the mutual fund and extensively use this document.",
            "Publishing it monthly is part of AMFI best practices guideline.",
            "Since fund factsheet is a marketing and information document, various SEBI regulations pertaining to information disclosure are applicable to it.",
            "The fund factsheet contains the basic information of each scheme such as the inception date, corpus size (AUM), current NAV, benchmark and a pictorial depiction of the fund\u2019s style of managing the fund."
          ],
          "formulas": []
        }
      ]
    },
    {
      "chapterNumber": 6,
      "moduleNumber": 1,
      "moduleTitle": "Module 1: Mutual Fund Distributors",
      "title": "Fund Distribution And Channel Management Practices",
      "weightageMarks": 4,
      "subchapters": [
        {
          "code": "6.1",
          "subchapterNumber": 1,
          "title": "The role and importance of Mutual Fund distributors",
          "pageRange": "Pages 122\u2013123",
          "videoUrl": "/videos/nism-vd/ch06_sub6_1.mp4",
          "durationSeconds": 62,
          "subTopics": [],
          "keyPoints": [
            "An investor needs to invest the money in a portfolio of various investment options to achieve financial goals.",
            "This process of building a portfolio could be achieved with the help of the selection of a basket of mutual fund schemes.",
            "This fund manager could be a mutual fund manager managing a mutual fund portfolio in line with the scheme\u2019s investment objectives, as discussed earlier.",
            "The fund manager analyses various inputs and data points including the company specific or industry specific information, and economy wide factors.",
            "The analysis may include liquidity aspects in the market, and the mood of the market participants."
          ],
          "formulas": []
        },
        {
          "code": "6.2",
          "subchapterNumber": 2,
          "title": "Different kinds of Mutual Fund distributors",
          "pageRange": "Pages 123\u2013125",
          "videoUrl": "/videos/nism-vd/ch06_sub6_2.mp4",
          "durationSeconds": 64,
          "subTopics": [
            "Individual players",
            "Non-individual entities"
          ],
          "keyPoints": [
            "While the category of distributors is also varied, the platforms used are also many.",
            "Funds may be distributed through the traditional method of using paper-based application forms, or through electronic platforms such as websites, mobile phones and stock exchanges.",
            "India has a long history of distribution of financial products through individuals.",
            "Both Life Insurance Corporation of India Ltd (LIC), and Unit Trust of India (UTI) depended on a huge force of individual agents.",
            "While the two institutions made various products and s olutions available, the agency force (i.e., individual agents) ensured these products reached the households."
          ],
          "formulas": []
        },
        {
          "code": "6.3",
          "subchapterNumber": 3,
          "title": "Modes of distribution",
          "pageRange": "Pages 125\u2013128",
          "videoUrl": "/videos/nism-vd/ch06_sub6_3.mp4",
          "durationSeconds": 65,
          "subTopics": [
            "Online Channel Partners",
            "Stock Exchange Platforms",
            "MF Utilities",
            "Computer-based and Mobile-based Apps offered by distributors"
          ],
          "keyPoints": [
            "Traditionally, not just mutual funds, but all financial products were distributed through the use of application forms printed on paper.",
            "This process involved carrying physical forms to the client\u2019s place and then depositing those forms at the respective official points of acceptance (OPOAs).",
            "With the advent of the internet and mobile phones, the distribution channel shifted to digital mode.",
            "Of late, the balance is shifting towards digital transactions, though the physical paper-based transactions continues.",
            "Many distributors and their investors still prefer the paper mode, whereas the new age Internet-based businesses, viz. e - commerce platforms, and online distributors operate entirely through the digital mode."
          ],
          "formulas": []
        },
        {
          "code": "6.4",
          "subchapterNumber": 4,
          "title": "Pre-requisites to become Distributor of a Mutual Fund",
          "pageRange": "Pages 128\u2013131",
          "videoUrl": "/videos/nism-vd/ch06_sub6_4.mp4",
          "durationSeconds": 70,
          "subTopics": [
            "Procedure for getting empaneled as a mutual fund distributor with AMC"
          ],
          "keyPoints": [
            "An Asset Management Company may appoint an individual, bank, non-banking finance company or distribution company as a distributor.",
            "Any entity engaged in sale and/or distribution of mutual fund products, shall also be eligible to offer products under the SIF, subject to such entity fulfilling additional eligibility criteria as specified by SEBI.",
            "In order to be eligible to sell or market mutual funds, the following are compulsory: \u2022 Obtaining NISM Certification \u2022 The individual needs to pass the NISM certification examination mandated by SEBI.",
            "The process consists of document verification and a biometric process.",
            "This is done at the PoS at the time of submission of documents (both for new registrations and for renewal of ARN)."
          ],
          "formulas": []
        },
        {
          "code": "6.5",
          "subchapterNumber": 5,
          "title": "Revenue for a Mutual Fund distributor",
          "pageRange": "Pages 131\u2013136",
          "videoUrl": "/videos/nism-vd/ch06_sub6_5.mp4",
          "durationSeconds": 71,
          "subTopics": [
            "Concept of Trail Commission",
            "Additional commission for promoting mutual funds",
            "Applicability of GST on distributors commission"
          ],
          "keyPoints": [
            "The mutual fund distributor earns revenue in the form of commission income for the distribution of the mutual fund products/schemes in the manner specified by SEBI from time to time.",
            "SEBI has withdrawn the benefits of upfront commission and transaction cha rges for the MFDs.",
            "The trail commission is typically paid on monthly basis as per the commission structure decided by the respective AMCs as per their business policy.",
            "In short, MFDs are paid only trail commission and, such trail commission can bepaid only in monetary terms.",
            "Trail Commission Trail commission is calculated as a percentage of the net assets attributable to the Units sold by the distributor."
          ],
          "formulas": [
            "Daily Trail Commission = Daily Scheme AUM \u00d7 (Annual Trail Rate \u00f7 365)"
          ]
        },
        {
          "code": "6.6",
          "subchapterNumber": 6,
          "title": "Commission Disclosure mandated by SEBI",
          "pageRange": "Pages 136\u2013137",
          "videoUrl": "/videos/nism-vd/ch06_sub6_6.mp4",
          "durationSeconds": 63,
          "subTopics": [],
          "keyPoints": [
            "Mutual Funds/AMCs shall also submit the above data to AMFI.",
            "AMFI shall disclose the consolidated data in this regard on its website.",
            "In case the data indicates that a distributor has an excessive portfolio turnover ratio, i.e., more than two times the industry average, AMCs conduct an additional due diligence of such distributors.",
            "Mutual Funds/ AMCs are required to submit the above data to AMFI and consolidated data with respect to the same will be disclosed on the AMFI website.",
            "AUM raised over Rs. 100 cr ores across the industry in the non-institutional category but including high net worth individuals (HNIs)."
          ],
          "formulas": []
        },
        {
          "code": "6.7",
          "subchapterNumber": 7,
          "title": "Due Diligence Process by AMCs for Distributors of Mutual Funds",
          "pageRange": "Pages 137\u2013138",
          "videoUrl": "/videos/nism-vd/ch06_sub6_7.mp4",
          "durationSeconds": 55,
          "subTopics": [],
          "keyPoints": [
            "AUM raised over Rs. 100 crores across the industry in the non-institutional category but including high net worth individuals (HNIs) c.",
            "The commission received of over Rs. 1 Crore p.a. across industry d.",
            "Business model, experience and proficiency in the business.",
            "Record of regulatory/statutory levies, fines and penalties, legal suits, customer compensations made; causes for these and resultant corrective actions taken.",
            "Review of associates and subsidiaries on the above factors."
          ],
          "formulas": []
        },
        {
          "code": "6.8",
          "subchapterNumber": 8,
          "title": "Difference between distributors and Investment Advisors",
          "pageRange": "Pages 138\u2013140",
          "videoUrl": "/videos/nism-vd/ch06_sub6_8.mp4",
          "durationSeconds": 64,
          "subTopics": [
            "Execution only"
          ],
          "keyPoints": [
            "This definition makes it clear that any person who holds out as an investment advisor would be covered.",
            "So, a distributor cannot call themselves an investment advisor.",
            "Further, an investment advisor cannot earn both from advisory as well as distribution commission so this needs to be known as both the activities need to be separated.",
            "This refers to a service where a distributor represents to offer advice while distributing the product, it will be subject to the principle of \u2018appropriateness\u2019 of products to that customer category.",
            "Appropriateness is defined as selling only that product that is identified as best suited for investors within a defined upper ceiling of risk appetite."
          ],
          "formulas": []
        },
        {
          "code": "6.9",
          "subchapterNumber": 9,
          "title": "Nomination facilities to Agents/Distributors and Payment of Commission to Nominee",
          "pageRange": "Pages 140\u2013142",
          "videoUrl": "/videos/nism-vd/ch06_sub6_9.mp4",
          "durationSeconds": 63,
          "subTopics": [],
          "keyPoints": [
            "The livelihood of a large number of mutual fund distributors (self-employed individuals) depend son the commission income, primarily the trail commission.",
            "The mutual fund distributor builds his long-term source of income by bringing-in business.",
            "In case of the death of a mutual fund distributor (MFD), there would be a loss of income for his/her family.",
            "Therefore, the AMCs provide nomination facility to the mutual fund distributors at the time of empanelment.",
            "At the same time, the due diligence process mentioned above also defines the customer relationships or transactions only in two ways, viz. advisory, or execution only."
          ],
          "formulas": []
        },
        {
          "code": "6.10",
          "subchapterNumber": 10,
          "title": "Change of distributor",
          "pageRange": "Pages 142\u2013145",
          "videoUrl": "/videos/nism-vd/ch06_sub6_10.mp4",
          "durationSeconds": 52,
          "subTopics": [],
          "keyPoints": [
            "The distributor also keeps getting compensation for such efforts.",
            "In order to remove any possibility of any wrongdoing, e.g., inducing or forcing the investor to request a change of distributor code in the folio, the industry has taken a decision.",
            "In case of a change of distributor code in a folio, no commission would be payable to any distributor, ne ither the old one nor the new one.",
            "Investors can choose to change their distributor or go direct.",
            "This needs to be done through a written request by the investor."
          ],
          "formulas": []
        }
      ]
    },
    {
      "chapterNumber": 7,
      "moduleNumber": 1,
      "moduleTitle": "Module 1: Mutual Fund Distributors",
      "title": "Net Asset Value, Total Expense Ratio And Pricing Of Units",
      "weightageMarks": 5,
      "subchapters": [
        {
          "code": "7.1",
          "subchapterNumber": 1,
          "title": "Fair Valuation Principles",
          "pageRange": "Pages 145\u2013148",
          "videoUrl": "/videos/nism-vd/ch07_sub7_1.mp4",
          "durationSeconds": 54,
          "subTopics": [],
          "keyPoints": [
            "An investor in a mutual fund scheme is the beneficial owner of the units one has bought.",
            "Expand this further, and it means that the ownership of the mutual fund scheme is collectively in the hands of all the investors at any point in time.",
            "At the same time, the investors can sell their units and new investors can buy.",
            "In such a case, it becomes very important that any investor in the scheme gets a fair price for one\u2019s investments.",
            "In order to ensure such fair treatment to all investors, SEBI has laid down certain fair valuation principles."
          ],
          "formulas": []
        },
        {
          "code": "7.2",
          "subchapterNumber": 2,
          "title": "Computation of Net Assets of Mutual Fund Scheme and NAV",
          "pageRange": "Pages 148\u2013156",
          "videoUrl": "/videos/nism-vd/ch07_sub7_2.mp4",
          "durationSeconds": 72,
          "subTopics": [
            "Net Assets of Scheme",
            "Net Asset Value",
            "Mark to Market",
            "Total Expenses in Mutual Fund Scheme"
          ],
          "keyPoints": [
            "Investors have bought 20 crore units of a mutual fund scheme at Rs. 10 each.",
            "The scheme has thus mobilized 20 crore units X Rs. 10 per unit i.e., Rs 200 crore.",
            "An amount of Rs. 140 crores, invested in equities, has appreciated by 10 percent.",
            "The balance amount of Rs 60 crore, mobilized from investors, was placed in bank deposits and money market instruments.",
            "Interest and dividend received by the scheme is Rs 8 crore, scheme expenses paid is Rs 4 crore, while a further expense of Rs 1 crore is payable."
          ],
          "formulas": [
            "NAV = (Market Value of Investments + Receivables + Accrued Income \u2212 Liabilities \u2212 Accrued Expenses) \u00f7 Total Units Outstanding"
          ]
        },
        {
          "code": "7.3",
          "subchapterNumber": 3,
          "title": "Dividends & Distributable Reserves",
          "pageRange": "Pages 156\u2013158",
          "videoUrl": "/videos/nism-vd/ch07_sub7_3.mp4",
          "durationSeconds": 60,
          "subTopics": [],
          "keyPoints": [
            "This is done, to ensure that sale and re-purchase transactions are affected at the true worth of the unit, including the gains on the investment portfolio.",
            "Similarly, it was seen that income and expense are accounted on the basis of the accrual principle.",
            "Therefore, even though they may not have been received or paid, they are accrued as income or expense, if they relate to a period until the accounting date.",
            "The securities need to be sold, for the scheme to be sure about the capital gains i.e., the capital gains need to be realized.",
            "SEBI guidelines stipulate those dividends can bepaid out of distributable reserves."
          ],
          "formulas": []
        },
        {
          "code": "7.4",
          "subchapterNumber": 4,
          "title": "Concept of Entry and Exit Load and its impact on NAV",
          "pageRange": "Pages 158\u2013159",
          "videoUrl": "/videos/nism-vd/ch07_sub7_4.mp4",
          "durationSeconds": 50,
          "subTopics": [],
          "keyPoints": [
            "A distinctive feature of open-ended schemes is the ongoing facility to acquire new units from the scheme (sale transaction) or sell units back to the scheme (re-purchase transaction).",
            "In the past, schemes were permitted to keep the Sale Price higher than the NAV.",
            "The difference between the Sale Price and NAV was called the \u201centry load\u201d.",
            "Schemes are permitted to keep the re-purchase Price lower than the NAV.",
            "The difference between the NAV and re-purchase Price is called the \u201cexit load\u201d."
          ],
          "formulas": []
        },
        {
          "code": "7.5",
          "subchapterNumber": 5,
          "title": "Key Accounting and Reporting Requirements",
          "pageRange": "Page 159",
          "videoUrl": "/videos/nism-vd/ch07_sub7_5.mp4",
          "durationSeconds": 52,
          "subTopics": [],
          "keyPoints": [
            "The auditor for the AMC has to be different from that of the schemes.",
            "Norms are prescribed on when interest, dividend, bonus issues, rights issues etc. should be reflected for in the accounts.",
            "NAV is to be calculated up to 4 decimal places in the case of index funds, liquid funds and other debt funds.",
            "NAV for equity and balanced funds is to be calculated up to at least 2 decimal places.",
            "The frequency of disclosures of NAV, Portfolio and Scheme accounts was discussed earlier."
          ],
          "formulas": []
        },
        {
          "code": "7.6",
          "subchapterNumber": 6,
          "title": "NAV, Total expense ratio and pricing of units for the Segregated Portfolio",
          "pageRange": "Pages 159\u2013161",
          "videoUrl": "/videos/nism-vd/ch07_sub7_6.mp4",
          "durationSeconds": 76,
          "subTopics": [],
          "keyPoints": [
            "To ensure fair treatment to all investors in case of a credit event and to deal with liquidity risk, SEBI has permitted creation of segregated portfolio of debt and money market instruments by mutual funds schemes.",
            "The key provision with respect to the NAV, TER and pricing of units are: \u2022 AMC shall not charge investment and advisory fees on the segregated portfolio.",
            "Adequate disclosure of the segregated portfolio shall appear in all scheme related documents, in monthly and half-yearly portfolio disclosures and in the annual report of the mutual fund and the scheme.",
            "Segregated portfolio is discussed in details in Chapter 10.",
            "Segregated portfolio shall mean a portfolio, comprising of debt or money market instrument affected by a credit event, that has been segregated in a mutual fund scheme."
          ],
          "formulas": []
        }
      ]
    },
    {
      "chapterNumber": 8,
      "moduleNumber": 1,
      "moduleTitle": "Module 1: Mutual Fund Distributors",
      "title": "Taxation",
      "weightageMarks": 3,
      "subchapters": [
        {
          "code": "8.1",
          "subchapterNumber": 1,
          "title": "Applicability of taxes in respect of Mutual Funds",
          "pageRange": "Pages 161\u2013163",
          "videoUrl": "/videos/nism-vd/ch08_sub8_1.mp4",
          "durationSeconds": 50,
          "subTopics": [
            "Income from investment in mutual fund units",
            "Income earned by mutual fund schemes",
            "Income earned by the investor from investment in mutual fund units"
          ],
          "keyPoints": [
            "Investors must consider the effect of taxes on their investment returns.",
            "It is not how much you earn, but how much you keep after taxes that counts.",
            "As a mutual fund is a pass-through vehicle, we must consider the income at two levels \u2013 income earned by the fund, and income earned by the investor.",
            "The schemes of the mutual funds invest in marketable securities like shares and debentures.",
            "These securities generate income in the form of dividend or interest."
          ],
          "formulas": []
        },
        {
          "code": "8.2",
          "subchapterNumber": 2,
          "title": "Capital Gains",
          "pageRange": "Pages 163\u2013165",
          "videoUrl": "/videos/nism-vd/ch08_sub8_2.mp4",
          "durationSeconds": 55,
          "subTopics": [],
          "keyPoints": [
            "When a unitholder sells units of the scheme, the selling price could be different from the price at which the units were bought.",
            "The difference between the purchase price of the units and the selling price of the units would be treated as capital gain (or loss).",
            "Capital gains tax is classified depending on the period of holding and the type of funds invested in.",
            "Capital gains are classified into two categories: short term capital gains and long-term capital gains.",
            "For classifying assets into long-term and short-term, there will only be two holding periods: 12 months and 24 months."
          ],
          "formulas": []
        },
        {
          "code": "8.3",
          "subchapterNumber": 3,
          "title": "Income Distribution cum Capital Withdrawal",
          "pageRange": "Pages 165\u2013167",
          "videoUrl": "/videos/nism-vd/ch08_sub8_3.mp4",
          "durationSeconds": 63,
          "subTopics": [],
          "keyPoints": [
            "Dividend income from mutual funds used to be tax-free in the hands of the investor.",
            "Earlier, there was no tax payable at all, irrespective of how much dividend one earned.",
            "To that extent, although the dividend was tax-free, the NAV reduced to the extent of the dividend as well as the dividend distribution tax.",
            "Thus, this tax had an impact on the investor\u2019s after-tax returns.",
            "In the Union Budget presented by the finance minister in February 2020, the situation changed."
          ],
          "formulas": [
            "Post-Tax IDCW = Gross IDCW Distributed \u2212 Applicable Slab Tax & TDS (if threshold exceeded)"
          ]
        },
        {
          "code": "8.4",
          "subchapterNumber": 4,
          "title": "Stamp Duty on Mutual Fund Units",
          "pageRange": "Page 167",
          "videoUrl": "/videos/nism-vd/ch08_sub8_4.mp4",
          "durationSeconds": 61,
          "subTopics": [],
          "keyPoints": [
            "Transfer of mutual fund units (such as transfers between demat accounts) is subject to payment of stamp duty* @ 0.015%.",
            "Tested under Module 1: Mutual Fund Distributors for conceptual clarity, distributor suitability, and market practice.",
            "Intermediaries must apply stamp duty on mutual fund units rules in strict accordance with SEBI and Exchange circulars.",
            "Candidates should verify numerical conventions, settlement rules, and disclosures across Pages 167\u2013167.",
            "Mastery of Section 8.4 supports compliant client advisory and risk disclosure workflows."
          ],
          "formulas": []
        },
        {
          "code": "8.5",
          "subchapterNumber": 5,
          "title": "Setting off of Capital Gains and Losses under Income Tax Act",
          "pageRange": "Pages 167\u2013168",
          "videoUrl": "/videos/nism-vd/ch08_sub8_5.mp4",
          "durationSeconds": 71,
          "subTopics": [],
          "keyPoints": [
            "The Income Tax Act provides for taxation under various heads of income viz. salaries, income from house property, profits & gains of business or profession, capital gains, and income from other sources.",
            "In the normal course, one would expect that a loss in one head of income can be adjusted (set off) against gains in another head of income, since a person is liable to pay tax on the total income for the year.",
            "This will also include triggers from past SIP/STP registrations.",
            "Several other factors go into taxation or tax exemption.",
            "Bonus Stripping Suppose an investor buys units of a scheme at Rs. 30. Thereafter, the scheme declares a 1:1 bonus issue i.e., the investor receives 1 new unit, for every unit that was bought earlier."
          ],
          "formulas": []
        },
        {
          "code": "8.6",
          "subchapterNumber": 6,
          "title": "Securities Transaction Tax",
          "pageRange": "Pages 168\u2013169",
          "videoUrl": "/videos/nism-vd/ch08_sub8_6.mp4",
          "durationSeconds": 54,
          "subTopics": [],
          "keyPoints": [
            "STT is not applicable on purchase of units of an equity scheme.",
            "It is also not applicable to transactions in debt securities or debt mutual fund schemes.",
            "Intermediaries must apply securities transaction tax rules in strict accordance with SEBI and Exchange circulars.",
            "Candidates should verify numerical conventions, settlement rules, and disclosures across Pages 168\u2013169.",
            "Mastery of Section 8.6 supports compliant client advisory and risk disclosure workflows."
          ],
          "formulas": []
        },
        {
          "code": "8.7",
          "subchapterNumber": 7,
          "title": "Tax benefit under Section 80C of the Income Tax Act",
          "pageRange": "Pages 169\u2013170",
          "videoUrl": "/videos/nism-vd/ch08_sub8_7.mp4",
          "durationSeconds": 63,
          "subTopics": [],
          "keyPoints": [
            "Certain mutual fund schemes, known as Equity Linked Savings Schemes (ELSS Tax Saver) are eligible for deduction under Section 80C of the Income Tax Act under the old tax regime.",
            "As the name suggests, this is an equity-linked scheme, and hence the scheme invests in equity shares.",
            "The benefit is available up to Rs. 1.50 lacs per year per taxpayer in case of individuals and HUFs, under the Old Tax Regime.",
            "The scheme has a lock-in period of three years from the date of investment.",
            "First, this is one of the eligible investments under Section 80C, where the limit is to be shared across the eligible avenues."
          ],
          "formulas": []
        },
        {
          "code": "8.8",
          "subchapterNumber": 8,
          "title": "Tax Deducted at Source",
          "pageRange": "Page 170",
          "videoUrl": "/videos/nism-vd/ch08_sub8_8.mp4",
          "durationSeconds": 61,
          "subTopics": [],
          "keyPoints": [
            "There is no TDS on re-purchase proceeds to resident investors.",
            "In case of dividends (IDCW) from mutual fund schemes, even for resident Indians, TDS is applicable.",
            "The tax is required to be deducted at 10 percent on the dividend amount if it exceeds Rs. 10,000. Further, Government of India has entered into Double Taxation Avoidance Agreements (DTAA) with several countries.",
            "These agreements too, specify rates for Withhol ding Tax.",
            "The TDS applicable for non-resident investors is the lower of the rate specified in the income tax regulations or the tax specified in the DTAA of the country where the investor is resident."
          ],
          "formulas": []
        },
        {
          "code": "8.9",
          "subchapterNumber": 9,
          "title": "Applicability of GST",
          "pageRange": "Pages 170\u2013173",
          "videoUrl": "/videos/nism-vd/ch08_sub8_9.mp4",
          "durationSeconds": 76,
          "subTopics": [],
          "keyPoints": [
            "AMC(s) can charge GST, as per applicable Taxation Laws, to the schemes within the limits prescribed under SEBI (Mutual Fund) Regulations.",
            "As per SEBI regulations from 1 April 2026, the cost structure is base expense ratio + execution brokerage with specified limits + statutory levies e.g. GST.",
            "No charges other than the base expense ratio, brokerage cost, transaction cost, statutory levy and exit load including levies as may be specified by the Board, shall be charged to the investors.",
            "GST on fees paid on investment management and advisory fees shall be charged to the scheme in addition to the overall limits specified as per the Total Expense Ratio (TER) provisions.",
            "GST on all the fees other than investment and advisory fees shall be charged to the scheme within the maximum limit of TER."
          ],
          "formulas": []
        }
      ]
    },
    {
      "chapterNumber": 9,
      "moduleNumber": 1,
      "moduleTitle": "Module 1: Mutual Fund Distributors",
      "title": "Investor Services",
      "weightageMarks": 10,
      "subchapters": [
        {
          "code": "9.1",
          "subchapterNumber": 1,
          "title": "The NFO process",
          "pageRange": "Pages 173\u2013174",
          "videoUrl": "/videos/nism-vd/ch09_sub9_1.mp4",
          "durationSeconds": 56,
          "subTopics": [],
          "keyPoints": [
            "New Fund Offer Units in a mutual fund scheme are offered to investors for the first time through a New Fund Offer (NFO).",
            "The following are a few key steps leading to the NFO: \u2022 The Asset Management Company (AMC) decides on a scheme to take to the market.",
            "Hence, the NFO has to be in a category where the AMC does not already have a fund/scheme.",
            "Alternatively, it has to be in a category where an AMC can have multiple funds/schemes e.g., Sector/Theme, Index or Fund of Funds.",
            "The observations that SEBI makes on the SID need to be incorporated."
          ],
          "formulas": []
        },
        {
          "code": "9.2",
          "subchapterNumber": 2,
          "title": "New Fund Offer Price/On-going Offer Price for subscription",
          "pageRange": "Pages 174\u2013175",
          "videoUrl": "/videos/nism-vd/ch09_sub9_2.mp4",
          "durationSeconds": 58,
          "subTopics": [],
          "keyPoints": [
            "New Fund Offer (NFO) Price is the price per unit that the investors have to pay to invest during the NFO.",
            "Ongoing price for purchase, redemption (sale) /switch outs (to other schemes/plans of the Mutual Fund) by investors is the price at which the investor purchases or receives redemptions/switch-outs.",
            "Since there is no entry load as per regulation, sale price of units is same as NAV.",
            "Redemption price also is same as NAV, except if there is exit load.",
            "Mastery of Section 9.2 supports compliant client advisory and risk disclosure workflows."
          ],
          "formulas": []
        },
        {
          "code": "9.3",
          "subchapterNumber": 3,
          "title": "Investment Plans and Services",
          "pageRange": "Pages 175\u2013179",
          "videoUrl": "/videos/nism-vd/ch09_sub9_3.mp4",
          "durationSeconds": 51,
          "subTopics": [
            "Direct and Regular Plans"
          ],
          "keyPoints": [
            "Regular Plans Chapter 6 discussed various fund distribution practices.",
            "Investors have a choice of going through the distributors or invest directly through the AMC.",
            "Since the distribution services involve charges with respect to the various services provided by the distributor, any investor going direct is assumed to have decided not to avail those services.",
            "In such a case, the investor may not bear the cost of such services.",
            "Both these would have different total expense ratio (TER)."
          ],
          "formulas": []
        },
        {
          "code": "9.4",
          "subchapterNumber": 4,
          "title": "Allotment of Units to the Investor",
          "pageRange": "Pages 179\u2013180",
          "videoUrl": "/videos/nism-vd/ch09_sub9_4.mp4",
          "durationSeconds": 66,
          "subTopics": [],
          "keyPoints": [
            "NFO: Since entry load is banned, units in an NFO are sold at the face value i.e., Rs. 10. Therefore, the investment amount divided by Rs. 10 would give the number of units the investor has bought.",
            "Subject to the receipt of the specified minimum subscription amount for the scheme, full allotment is made to all valid applications received during the New Fund Offer.",
            "The Trustee reserves the right, at their discretion without assigning any reason thereof, to reject any application.",
            "Allotment is completed within 5 business days after the closure of the New Fund Offer.",
            "Allotment of units and despatch of allotment advice to FPIs (Foreign Portfolio Investors) is subject to RBI approval if required."
          ],
          "formulas": []
        },
        {
          "code": "9.5",
          "subchapterNumber": 5,
          "title": "Account statements for investments",
          "pageRange": "Pages 180\u2013181",
          "videoUrl": "/videos/nism-vd/ch09_sub9_5.mp4",
          "durationSeconds": 66,
          "subTopics": [],
          "keyPoints": [
            "Monthly Statement of Account Mutual funds issue the Statement of Account every month if there is a transaction during the month.",
            "It shows for each transaction (sale/re-purchase), the value of the transaction, the relevant NAV and the number of units transacted.",
            "Besides, it also provides the closing balance of units held in that folio and the value of those units based on the latest NAV.",
            "Annual Account Statement The Mutual Funds provide the Account Statement to the Unit-holders who have not transacted during the last six months prior to the date of generation of account statements.",
            "The Account Statement reflects the latest closing balance and value of the units prior to the date of generation of the account statement."
          ],
          "formulas": []
        },
        {
          "code": "9.6",
          "subchapterNumber": 6,
          "title": "Mutual Fund Investors",
          "pageRange": "Pages 181\u2013183",
          "videoUrl": "/videos/nism-vd/ch09_sub9_6.mp4",
          "durationSeconds": 60,
          "subTopics": [],
          "keyPoints": [
            "Following are the types of individual investors: \u2022 Resident Indian adult individuals, above the age of 18: They can invest, either singly or jointly (not exceeding three names).",
            "For existing folios, the AMCs shall in sist upon a Change of Pay-out Bank mandate before redemption is processed.",
            "The head of the family (called \u201cKarta\u201d) invests on behalf of the family.",
            "Against his name in the application, he would add the letters \u201cHUF\u201d to show that the investment belongs to the family.",
            "As part of the documentation, they need to provide their PIO (Person of Indian Origin) Card/OCI (Overseas Citizenship of India) Card."
          ],
          "formulas": []
        },
        {
          "code": "9.7",
          "subchapterNumber": 7,
          "title": "Filling the Application Form for Mutual Funds",
          "pageRange": "Pages 183\u2013187",
          "videoUrl": "/videos/nism-vd/ch09_sub9_7.mp4",
          "durationSeconds": 63,
          "subTopics": [],
          "keyPoints": [
            "The information required to be provided in the application form is discussed below.",
            "Direct Plan and Regular Plan Investors have the option to invest (purchase or subscribe to mutual fund units) directly without routing the investment through a distributor (Direct Plan).",
            "In this case, the investor must mention \u201cDirect\u201d in the space provided in the application form for entering the AMFI Registration Number (ARN).",
            "If the investment (purchase/subscription) is routed through a distributor/Advisor (Regular Plan) then the ARN/RIA number and other details have to be provided in the space provided for the same.",
            "Unit Holder Information A mutual fund investment can have up to three holders."
          ],
          "formulas": []
        },
        {
          "code": "9.8",
          "subchapterNumber": 8,
          "title": "Financial Transactions with Mutual Funds",
          "pageRange": "Pages 187\u2013200",
          "videoUrl": "/videos/nism-vd/ch09_sub9_8.mp4",
          "durationSeconds": 64,
          "subTopics": [
            "Payment Mechanism for mutual fund purchases",
            "Payment Mechanism for Repurchase of Units"
          ],
          "keyPoints": [
            "The mutual fund would need the completed application form with the prescribed documentation and the requisite investment amount, to allot an investment folio in the name of the investor.",
            "Application forms are available with offices of AMCs, distributors and Investor Service Centres (ISCs).",
            "An existing investor can also use the application form to make fresh purchases in other schemes of the same mutual fund or even make additional purchases in a scheme.",
            "In this case, the assigned folio number has to be provided and all the personal information already captu red under the folio will apply to the new investment being made also.",
            "The information on unitholders does not have to be provided again."
          ],
          "formulas": []
        },
        {
          "code": "9.9",
          "subchapterNumber": 9,
          "title": "Cut-off Time and Time Stamping",
          "pageRange": "Pages 200\u2013204",
          "videoUrl": "/videos/nism-vd/ch09_sub9_9.mp4",
          "durationSeconds": 56,
          "subTopics": [],
          "keyPoints": [
            "As seen earlier, the sale and re-purchase prices are a function of the applicable NAV.",
            "In order to ensure fairness to investors, SEBI has prescribed cut-off timing to determine the applicable NAV.",
            "Until now, investors who gave a cheque for below Rs 2,00,000 got the same day\u2019s NAV, while those putting more got the NAV of the day when the cheque was realised.",
            "Equity Oriented Funds, Debt funds (Other than Liquid funds) Redemptions and Switch outs 3.00pm Same day NAV if received before cut off time.",
            "Next business day NAV for applications received after cut off time."
          ],
          "formulas": []
        },
        {
          "code": "9.10",
          "subchapterNumber": 10,
          "title": "KYC Requirements for Mutual Fund Investors",
          "pageRange": "Pages 204\u2013212",
          "videoUrl": "/videos/nism-vd/ch09_sub9_10.mp4",
          "durationSeconds": 81,
          "subTopics": [
            "KYC Documents",
            "KYC Registration Agencies",
            "KYC Process KYC Process entails the following:",
            "Additional Requirements applicable for Institutional Investors"
          ],
          "keyPoints": [
            "All investors, both individual and non-individual, including joint holders, NRIs, PoA holders and its issuers, and guardians in the case of minors have to be KYC compliant, irrespective of the investment value.",
            "The KYC process involves establishing the identity and address of the investor as required under the Anti-Money Laundering Laws.",
            "The application for investment must be accompanied by the acknowledgement for having completed the KYC process issued by the KYC Registration Agency (KRA).",
            "Broadly, mutual fund investors need to submit the following documents to the distributor or other capital market intermediary registered with SEBI, such as stock broker and depository participant.",
            "These categories of investors however have to provide an alternate document such as the Aadhaar card, Passport, Voter\u2019s Id, Driving License or other photo-identity card which serve as the proof of identity."
          ],
          "formulas": []
        },
        {
          "code": "9.11",
          "subchapterNumber": 11,
          "title": "Systematic Transactions",
          "pageRange": "Pages 212\u2013216",
          "videoUrl": "/videos/nism-vd/ch09_sub9_11.mp4",
          "durationSeconds": 74,
          "subTopics": [
            "Systematic Investment Plan (SIP)",
            "Systematic Withdrawal Plan (SWP)",
            "Systematic Transfer Plan (STP)",
            "Transfer of Income Distribution cum capital withdrawal plan"
          ],
          "keyPoints": [
            "Mutual funds provide transactional facilities that allow investors to tailor investments and structure pay-outs to suit their specific needs and goals.",
            "Signing up for systematic transactions also enables these transactions to be executed without the intervention of the investor everytime, thus protecting the portfolio from investor inertia.",
            "Investment Plan (SIP) It is considered a good practice to invest regularly, particularly in volatile markets such as equity markets.",
            "SIP is an approach where the investor invests constant amounts at regular intervals.",
            "If, in the first month, the NAV is Rs 10, the investor will be allotted Rs 1,000 \u00f7 Rs 10 i.e., 100 units."
          ],
          "formulas": [
            "SIP Average Acquisition Cost = Total Amount Invested \u00f7 Cumulative Units Allotted"
          ]
        },
        {
          "code": "9.12",
          "subchapterNumber": 12,
          "title": "Operational aspects of Systematic Transactions",
          "pageRange": "Pages 216\u2013220",
          "videoUrl": "/videos/nism-vd/ch09_sub9_12.mp4",
          "durationSeconds": 71,
          "subTopics": [],
          "keyPoints": [
            "Mutual funds specify the schemes in which systematic transactions are offered.",
            "The fund al so specifies the minimum investment for each tranche, the dates on which the transactions can be conducted and the minimum period for which the investor can sign up.",
            "From the available options, the investor can choose the amount of the periodic transaction, the frequency (monthly, quarterly, semi-annual, annual), the period over which the transaction will be done and the dates.",
            "In case of a minor investor, however, the SIP will be registered only till the date of the minor attaining majority even though the instructions may be for a period beyond the date of majority.",
            "A default SIP date, frequency, end date may be specified by the scheme which will be applied in case the investor does not make a selection."
          ],
          "formulas": []
        },
        {
          "code": "9.13",
          "subchapterNumber": 13,
          "title": "Non-Financial Transactions in Mutual Funds",
          "pageRange": "Pages 220\u2013226",
          "videoUrl": "/videos/nism-vd/ch09_sub9_13.mp4",
          "durationSeconds": 57,
          "subTopics": [
            "Nomination",
            "Pledge/Lien of Units",
            "Demat Account",
            "Change in Folio Details"
          ],
          "keyPoints": [
            "Most investors like clarity about what would happen to their unit-holding, in the unfortunate event of their demise.",
            "This clarity can be achieved by executing a Nomination Form, where the nominee\u2019s name is specified.",
            "Nomination can be made in favour of number of nominees (up to 3 ) and in the manner as prescribed by SEBI.",
            "Where there are multiple nominees, the unitholder(s) must define the percentage holding for each nominee making a total of 10 0 percent.",
            "If the percentages are not clearly indicated, then the nomination will be made equally among the nominees."
          ],
          "formulas": []
        },
        {
          "code": "9.14",
          "subchapterNumber": 14,
          "title": "Change in Status of Special Investor Categories",
          "pageRange": "Pages 226\u2013230",
          "videoUrl": "/videos/nism-vd/ch09_sub9_14.mp4",
          "durationSeconds": 69,
          "subTopics": [
            "Minor turned Major",
            "NRI to Resident Indian",
            "Change in Karta of HUF"
          ],
          "keyPoints": [
            "Minors, NRIs, HUFs investing through a constituted attorney constitute a special category of individual investors.",
            "Some of these investors do not make investments directly instead investments are made by designated entities on their behalf.",
            "It does not create any title or beneficial interest in the units in favour of the nominee after the death of the unit-holder.",
            "The inheritance laws applicable to the unit-holder too need to be considered by the investor if they are looking at nomination as a way of passing on their wealth to their heirs.",
            "As per new SEBI rules, investors subscribing to mutual fund units on or after August 1, 2022 will have the choice of either provide nomination or opt out of nomination by providing a signed declaration."
          ],
          "formulas": []
        },
        {
          "code": "9.15",
          "subchapterNumber": 15,
          "title": "Investor transactions \u2013 turnaround times",
          "pageRange": "Pages 230\u2013232",
          "videoUrl": "/videos/nism-vd/ch09_sub9_15.mp4",
          "durationSeconds": 55,
          "subTopics": [],
          "keyPoints": [
            "SEBI\u2019s guidelines prescribe the turnaround times for investors\u2019 transactions with the mutual fund.",
            "This interest cannot be charged to the scheme.",
            "This expense has to be borne by the AMC i.e., it cannot be charged to the scheme.",
            "CAS for each calendar month: As per the timeline specified by SEBI from time to time CAS for half year: As per the timeline specified by SEBI from time to time.",
            "For close ended schemes, units in demat form to be issued to unitholders within 2 working days of the receipt of the request from unitholders."
          ],
          "formulas": []
        },
        {
          "code": "9.16",
          "subchapterNumber": 16,
          "title": "Unclaimed Assets",
          "pageRange": "Pages 232\u2013233",
          "videoUrl": "/videos/nism-vd/ch09_sub9_16.mp4",
          "durationSeconds": 64,
          "subTopics": [],
          "keyPoints": [
            "In line with its core mandate of investor protection and safeguarding investor interests, SEBI has directed its efforts towards minimizing the creation of unclaimed assets in the securities market.",
            "In line with the above, the RTAs have developed a platform to trace inactive and unclaimed mutual fund folios.",
            "The platform is named Mutual Fund Investment Tracing and Retrieval Assistant (MITRA).",
            "The platform can be accessed through a link on the websites of the AMCs, the two QRTAs, AMFI and SEBI.",
            "Another measure to reduce unidentified unclaimed assets is to harness the power of the digital infrastructure: both publicly available DigiLocker and infrastructure of the SEBI registered KRAs."
          ],
          "formulas": []
        },
        {
          "code": "9.17",
          "subchapterNumber": 17,
          "title": "Voluntary Lock-in / Debit freeze facility to Mutual Fund folios",
          "pageRange": "Pages 233\u2013236",
          "videoUrl": "/videos/nism-vd/ch09_sub9_17.mp4",
          "durationSeconds": 68,
          "subTopics": [],
          "keyPoints": [
            "SEBI allows investors to voluntarily lock-in units as a precaution against any unauthorized redemption.",
            "A voluntary debit freeze facility to be introduced for Mutual Fund investors across demat and non-demat (i.e., Statement of Account) folios to ensure that no units are debited from such folios till the time they are unlocked.",
            "In the first phase, the facility to lock the folio will be provided to mutual fund investors by the RTAs through MF Central platform.",
            "Candidates should verify numerical conventions, settlement rules, and disclosures across Pages 233\u2013236.",
            "Mastery of Section 9.17 supports compliant client advisory and risk disclosure workflows."
          ],
          "formulas": []
        }
      ]
    },
    {
      "chapterNumber": 10,
      "moduleNumber": 1,
      "moduleTitle": "Module 1: Mutual Fund Distributors",
      "title": "Risk, Return And Performance Of Funds",
      "weightageMarks": 5,
      "subchapters": [
        {
          "code": "10.1",
          "subchapterNumber": 1,
          "title": "General and Specific Risk Factors",
          "pageRange": "Pages 236\u2013248",
          "videoUrl": "/videos/nism-vd/ch10_sub10_1.mp4",
          "durationSeconds": 49,
          "subTopics": [
            "General Risk Factors:",
            "Specific Risk Factors"
          ],
          "keyPoints": [
            "Chapter 1 covered various asset categories and the risks associated with those.",
            "This chapter would go deeper in understanding the risks involved in investing with mutual funds.",
            "The risk would be categorized between standard/general risks and those specific to individual asset categories.",
            "Investment, per se, involves taking and managing various risks.",
            "In such a case, it is important to understand which risks one is exposed to and how to manage those risks."
          ],
          "formulas": []
        },
        {
          "code": "10.2",
          "subchapterNumber": 2,
          "title": "Factors that affect Mutual Fund performance",
          "pageRange": "Pages 248\u2013250",
          "videoUrl": "/videos/nism-vd/ch10_sub10_2.mp4",
          "durationSeconds": 55,
          "subTopics": [
            "Difference between market/systematic risk and company specific risk"
          ],
          "keyPoints": [
            "Different asset classes have different characteristics.",
            "At the same time, different fund managers may adopt different approaches and strategies, which may also impact the performance of the schemes.",
            "Having said that, fund managers take certain risks in order to outperform the respective benchmark\u2019s performance.",
            "This means that the schemes may be subject to the risks that an asset class is exposed to, as well as the risks that the fund manager may choose or avoid.",
            "The various risks as applicable to the various scheme categories have been discussed earlier in this chapter."
          ],
          "formulas": []
        },
        {
          "code": "10.3",
          "subchapterNumber": 3,
          "title": "Drivers of Returns and Risk in a Scheme",
          "pageRange": "Pages 250\u2013259",
          "videoUrl": "/videos/nism-vd/ch10_sub10_3.mp4",
          "durationSeconds": 48,
          "subTopics": [
            "Factors Affecting Performance of Equity Schemes",
            "Factors affecting performance of Debt Schemes",
            "Factors Affecting Performance of Gold Funds",
            "Factors affecting performance of Real Estate funds"
          ],
          "keyPoints": [
            "The portfolio is the main driver of returns in a mutual fund scheme.",
            "The underlying factors are different for each asset class.",
            "Affecting Performance of Equity Schemes Equity as an asset class represents growth investment.",
            "The returns to an investor are primarily from appreciation in the value of the asset.",
            "The risk to the investor arises from the absence of defined and fixed returns from these investments that can be volatile from period to period."
          ],
          "formulas": []
        },
        {
          "code": "10.4",
          "subchapterNumber": 4,
          "title": "Measures of Returns",
          "pageRange": "Pages 259\u2013264",
          "videoUrl": "/videos/nism-vd/ch10_sub10_4.mp4",
          "durationSeconds": 79,
          "subTopics": [
            "Simple Return",
            "Annualized Return",
            "Compounded Return",
            "Compounded Annual Growth Rate"
          ],
          "keyPoints": [
            "The inflows can be from periodic payouts such as interest from fixed income securities and dividends from equity investments and gains or losses from a change in the value of the investment.",
            "The calculation of return for a period will take both the income earned and gains/loss into consideration, even if the gains/loss have not been realized.",
            "The Simple Return can be calculated with the following formula: i.e., 25 percent Thus, simple return is simply the change in the value of an investment over a period of time.",
            "Return Two investment options have indicated their returns since inception as 5 percent and 3 percent respectively.",
            "If the first investment was in existence for 6 months, and the second for 4 months, then the two returns are obviously not comparable."
          ],
          "formulas": [
            "Simple Return = ((End NAV \u2212 Start NAV) + Income Distributed) \u00f7 Start NAV \u00d7 100",
            "CAGR = ((Ending Value \u00f7 Beginning Value) ^ (1 / n)) \u2212 1"
          ]
        },
        {
          "code": "10.5",
          "subchapterNumber": 5,
          "title": "SEBI Norms regarding Representation of Returns by Mutual Funds in India",
          "pageRange": "Pages 264\u2013265",
          "videoUrl": "/videos/nism-vd/ch10_sub10_5.mp4",
          "durationSeconds": 55,
          "subTopics": [],
          "keyPoints": [
            "Mutual funds are not permitted to promise any returns, unless it is an assured returns scheme.",
            "Assured returns schemes call for a guarantor who is named in the SID.",
            "The guarantor will need to write out a cheque, if the scheme is otherwise not able to pay the assured return.",
            "So far, there has not been any assured return or guaranteed product; we have had capital protection-oriented funds.",
            "Advertisement Code and guidelines for disclosing performance related information of mutual fund schemes are prescribed by SEBI."
          ],
          "formulas": []
        },
        {
          "code": "10.6",
          "subchapterNumber": 6,
          "title": "Risks in fund investing with a focus on investors",
          "pageRange": "Pages 265\u2013267",
          "videoUrl": "/videos/nism-vd/ch10_sub10_6.mp4",
          "durationSeconds": 53,
          "subTopics": [
            "Risks in Debt Funds",
            "Risks in Hybrid Funds",
            "Risk in Real Estate Funds"
          ],
          "keyPoints": [
            "Section 10.1 of this book covered the discussion on various general and specific risk factors in mutual fund schemes.",
            "The same must be seen from the point of view of the investors.",
            "It is understood that the investor is taking some risks while in vesting in mutual funds.",
            "The risks discussed in section 10.1 must be seen in light of the objective for which an investor has invested the money.",
            "Risks in Equity Funds An investor would be exposed to the risk of price fluctuations in an equity fund."
          ],
          "formulas": []
        },
        {
          "code": "10.7",
          "subchapterNumber": 7,
          "title": "Measures of Risk",
          "pageRange": "Pages 267\u2013271",
          "videoUrl": "/videos/nism-vd/ch10_sub10_7.mp4",
          "durationSeconds": 57,
          "subTopics": [
            "Standard Deviation",
            "Modified Duration",
            "Weighted Average Maturity",
            "Credit Rating"
          ],
          "keyPoints": [
            "Therefore, to measure risk, generally the periodic returns (daily/weekly/fortnightly/monthly) are first worked out, and then their fluctuation is measured against the average return.",
            "The fluctuation or variation may be to the higher or lower side.",
            "The fluctuation in returns can be assessed in relation to itself, or in relation to some other index.",
            "Accordingly, the following risk measures are commonly used.",
            "A high standard deviation indicates greater volatility in the returns and greater risk."
          ],
          "formulas": [
            "Sharpe Ratio = (Scheme Return \u2212 Risk-Free Return) \u00f7 Standard Deviation"
          ]
        },
        {
          "code": "10.8",
          "subchapterNumber": 8,
          "title": "Certain Provisions with respect to Credit risk",
          "pageRange": "Pages 271\u2013279",
          "videoUrl": "/videos/nism-vd/ch10_sub10_8.mp4",
          "durationSeconds": 56,
          "subTopics": [
            "Gating or restriction on redemption in mutual funds",
            "Segregated portfolio or side pocketing"
          ],
          "keyPoints": [
            "In the debt markets, the credit risk arises on account of three things, viz., default, delay in payments, or rating downgrade.",
            "Any of these may result in fall in prices of the concerned debt securities.",
            "Whenever a credit event happens, it may lead to reduction in the trading volume of the respective paper.",
            "In such a case, mutual funds may come under stress, if a large part of the scheme is redeemed.",
            "Here is an example to understand this: Assume that a scheme worth Rs. 10,000 crores hold 8 percent exposure in a single debt paper \u2013 debenture \u2018M\u2019."
          ],
          "formulas": []
        }
      ]
    },
    {
      "chapterNumber": 11,
      "moduleNumber": 1,
      "moduleTitle": "Module 1: Mutual Fund Distributors",
      "title": "Mutual Fund Scheme Performance",
      "weightageMarks": 5,
      "subchapters": [
        {
          "code": "11.1",
          "subchapterNumber": 1,
          "title": "Benchmarks and Performance",
          "pageRange": "Pages 279\u2013280",
          "videoUrl": "/videos/nism-vd/ch11_sub11_1.mp4",
          "durationSeconds": 56,
          "subTopics": [],
          "keyPoints": [
            "Benchmarks Mutual fund schemes invest in the market for the benefit of Unit-holders.",
            "An approach to assess the performance is to pre-define a comparable \u2014 a benchmark \u2014 against which the scheme can be compared.",
            "Most benchmarks are constructed by stock exchanges, credit rating agencies, securities research houses or financial publications.",
            "The investment objective is clear on the index that the scheme would track.",
            "For instance, the investment objective of the scheme may change, or the construction of the index may change, or a better index may become available in the market."
          ],
          "formulas": []
        },
        {
          "code": "11.2",
          "subchapterNumber": 2,
          "title": "Price Return Index or Total Return Index",
          "pageRange": "Page 280",
          "videoUrl": "/videos/nism-vd/ch11_sub11_2.mp4",
          "durationSeconds": 57,
          "subTopics": [],
          "keyPoints": [
            "Earlier, the Mutual Fund schemes were benchmarked to the Price Return variant of an Index (PRI).",
            "PRI only captures capital gains of the index constituents.",
            "With effect from February 1, 2018, the mutual fund schemes are benchmarked to the Total Return variant of an Index (TRI).",
            "The Total Return variant of an index takes into account all dividends/interest payments that are generated from the basket of constituents that make up the index in addition to the capital gains.",
            "The scheme performance would be calculated after adding the dividends that the scheme has earned from the investments."
          ],
          "formulas": []
        },
        {
          "code": "11.3",
          "subchapterNumber": 3,
          "title": "Basis of choosing an appropriate performance benchmark",
          "pageRange": "Pages 280\u2013281",
          "videoUrl": "/videos/nism-vd/ch11_sub11_3.mp4",
          "durationSeconds": 63,
          "subTopics": [],
          "keyPoints": [
            "The selection of the benchmark for performance comparison must also be done keeping these in mind.",
            "SEBI/HO/IMD/DF3/CIR/P/2018/4 dated January 4, 2018. variant of the Index chosen as a benchmark.",
            "Thus, the scheme\u2019s benchmark must be chosen based on Scheme\u2019s investment objective, Investment strategy of the scheme, and the scheme\u2019s asset allocation pattern.",
            "All the three can be seen in the Scheme Information Document.",
            "Selection of a benchmark for the scheme of a mutual fund to be in alignment with the investment objective, asset allocation pattern and investment strategy of the scheme."
          ],
          "formulas": []
        },
        {
          "code": "11.4",
          "subchapterNumber": 4,
          "title": "Benchmarks for equity schemes",
          "pageRange": "Page 281",
          "videoUrl": "/videos/nism-vd/ch11_sub11_4.mp4",
          "durationSeconds": 67,
          "subTopics": [],
          "keyPoints": [
            "The following aspects of the investment objective (scheme type, choice of investment universe, portfolio concentration, underlying exposure) drive the choice of benchmark in equity schemes.",
            "Scheme Type A sector fund would invest in only the concerned sector; while there are some funds that invest in all sectors.",
            "Choice of Investment Universe Some equity funds investing in different sectors invest in large companies; while there are others that focus on mid-cap stocks or small cap stocks.",
            "S&P BSE Sensex and Nifty 50 indices are calculated based on 30 (in the case of Sensex) / 50 (in the case of Nifty) large companies.",
            "For midcap funds midcap indices such as Nifty Midcap 50 or S&P BSE Midcap are considered as better benchmarks."
          ],
          "formulas": []
        },
        {
          "code": "11.5",
          "subchapterNumber": 5,
          "title": "Benchmarks for Debt Schemes",
          "pageRange": "Pages 281\u2013283",
          "videoUrl": "/videos/nism-vd/ch11_sub11_5.mp4",
          "durationSeconds": 59,
          "subTopics": [],
          "keyPoints": [
            "Therefore, the benchmark for a hybrid fund is a blend of an equity and debt index.",
            "For instance, a hybrid scheme with asset allocation of about 65 percent in equity and balance in debt can use a synthetic index that is calculated as 65 percent of S&P BSE Sensex and 35 percent of I - Bex.",
            "Real Estate Funds A few real estate services companies have developed real estate indices.",
            "These have shorter histories, and are yet to earn the wider acceptance that the equity indices enjoy.",
            "International Funds The benchmark would depend on where the scheme proposes to invest."
          ],
          "formulas": []
        },
        {
          "code": "11.6",
          "subchapterNumber": 6,
          "title": "Benchmarks for Other Schemes",
          "pageRange": "Pages 283\u2013285",
          "videoUrl": "/videos/nism-vd/ch11_sub11_6.mp4",
          "durationSeconds": 70,
          "subTopics": [],
          "keyPoints": [
            "Having understood the concept of benchmarks, one can also do relative comparison viz. how did a scheme perform vis-\u00e0-vis its benchmark or peer group.",
            "Such comparisons are called relative return comparisons.",
            "If a comparison of relative returns indicates that a scheme earned a higher return than the benchmark, then that would be indicative of outperformance by the fund manager.",
            "In the reverse case, the initial premise would be that the fund manager under-performed.",
            "Such premises of outperformance or under-performance need to be validated through deeper performance reviews."
          ],
          "formulas": [
            "Sharpe Ratio = (Rp \u2212 Rf) \u00f7 \u03c3p   |   Treynor Ratio = (Rp \u2212 Rf) \u00f7 \u03b2p   |   Jensen's Alpha = Rp \u2212 [Rf + \u03b2p(Rm \u2212 Rf)]"
          ]
        },
        {
          "code": "11.7",
          "subchapterNumber": 7,
          "title": "Quantitative Measures of Fund Manager Performance",
          "pageRange": "Pages 285\u2013288",
          "videoUrl": "/videos/nism-vd/ch11_sub11_7.mp4",
          "durationSeconds": 54,
          "subTopics": [],
          "keyPoints": [
            "Therefore, the index fund too would have a Beta of 1, and it ought to earn the same return as the market.",
            "The difference between an index fund\u2019s return and the market return is the tracking error.",
            "Tracking error is a measure of the consistency of the out-performance of the fund manager relative to the benchmark.",
            "Earlier it was used as a measure of how closely an index fund tracked the returns from the benchmark to which it was indexed.",
            "Now, the tracking error is used to measure how consistently a fund is able to out-perform its benchmark."
          ],
          "formulas": []
        },
        {
          "code": "11.8",
          "subchapterNumber": 8,
          "title": "Tracking Error",
          "pageRange": "Pages 288\u2013289",
          "videoUrl": "/videos/nism-vd/ch11_sub11_8.mp4",
          "durationSeconds": 56,
          "subTopics": [],
          "keyPoints": [
            "These disclosures can be accessed through certain scheme documents and website of the fund house.",
            "The Scheme Information Document (SID) of each scheme needs to updated twice every year, accordingly, the scheme performance numbers have to be updated as a part of this exercise.",
            "That is where the fund fact sheet plays a vital role which is published on a monthly basis by all the fund houses.",
            "There are various portals that also could be used to access the scheme performance data.",
            "Mutual funds also make available product literature that can be used by distributors and investors to evaluate schemes."
          ],
          "formulas": []
        },
        {
          "code": "11.9",
          "subchapterNumber": 9,
          "title": "Scheme Performance Disclosure",
          "pageRange": "Pages 289\u2013294",
          "videoUrl": "/videos/nism-vd/ch11_sub11_9.mp4",
          "durationSeconds": 51,
          "subTopics": [],
          "keyPoints": [
            "It is mandatory for the AMCs to disclose the Information Ratio as a financial metric to measure the risk-adjusted return of a portfolio.",
            "This is the only measure of risk-adjusted returns that is mandatory to disclose.",
            "The information ratio must be disclosed by the AMCs on their website on a daily basis.",
            "It would also be available on AMFI website in a comparable format.",
            "By specifying the above method of calculation and disclosure norms, SEBI has standardized both."
          ],
          "formulas": []
        }
      ]
    },
    {
      "chapterNumber": 12,
      "moduleNumber": 1,
      "moduleTitle": "Module 1: Mutual Fund Distributors",
      "title": "Mutual Fund Scheme Selection",
      "weightageMarks": 10,
      "subchapters": [
        {
          "code": "12.1",
          "subchapterNumber": 1,
          "title": "Scheme Selection based on Investor needs, preferences and risk-profile",
          "pageRange": "Pages 294\u2013296",
          "videoUrl": "/videos/nism-vd/ch12_sub12_1.mp4",
          "durationSeconds": 61,
          "subTopics": [],
          "keyPoints": [
            "Investor Need The selection of a mutual fund scheme for an investor will depend upon the need that the investor has from the investment.",
            "Therefore, understanding mutual fund schemes should eventually help one to build a robust investment portfolio that helps to achieve the investor\u2019s investment objectives.",
            "It is in this context that this chapter would look at various approaches for building a portfolio of mutual fund schemes.",
            "At the outset, a portfolio of investments (or a portfolio of mutual funds) is a means to an end \u2013 a vehicle to achieve some objective.",
            "Therefore, the first step is to set one\u2019s financial goals."
          ],
          "formulas": []
        },
        {
          "code": "12.2",
          "subchapterNumber": 2,
          "title": "Risk levels in Mutual Fund schemes",
          "pageRange": "Pages 296\u2013298",
          "videoUrl": "/videos/nism-vd/ch12_sub12_2.mp4",
          "durationSeconds": 78,
          "subTopics": [],
          "keyPoints": [
            "In order to evaluate and select various mutual fund schemes, it is important to look at the risk-return profile of the various scheme categories.",
            "The mutual fund scheme categorization was covered in Chapter 2. The following discussion covers the risk-return characte ristics of different types of mutual fund schemes.",
            "Illustration 12.1.1: Risk-Return Hierarchy of mutual funds In illustration 12.1.1, as one moves from liquid funds to debt funds to hybrid funds to equity funds, the potential returns as well as the investment risks increases.",
            "Illustration 12.1.2 Risk-Return Hierarchy of debt funds 114 These are only indicative allocations shown in order to understand the point, and in no way, these should be taken as recommendations.",
            "In fact, the interest rate risk and credit risk are also discussed separately."
          ],
          "formulas": []
        },
        {
          "code": "12.3",
          "subchapterNumber": 3,
          "title": "Scheme Selection based on investment strategy of Mutual Funds",
          "pageRange": "Pages 298\u2013305",
          "videoUrl": "/videos/nism-vd/ch12_sub12_3.mp4",
          "durationSeconds": 52,
          "subTopics": [],
          "keyPoints": [
            "For the purpose of selection of mutual fund schemes, the investment objective, the investment strategy and the portfolio characteristics are important factors.",
            "As seen earlier, each mutual fund scheme starts with an investment objective.",
            "The investment strategy of the schemes is devis ed in order to achieve the investment objective.",
            "The portfolio is constructed in line with the investment strategy.",
            "Each of them has a different risk and return characteristics."
          ],
          "formulas": []
        },
        {
          "code": "12.4",
          "subchapterNumber": 4,
          "title": "Selection of Mutual Fund scheme offered by different AMCs or within the scheme category",
          "pageRange": "Pages 305\u2013309",
          "videoUrl": "/videos/nism-vd/ch12_sub12_4.mp4",
          "durationSeconds": 56,
          "subTopics": [],
          "keyPoints": [
            "Different AMCs have different approaches, styles and value systems in doing business.",
            "An investor has to be comfortable with the AMC, before investing in any of its schemes.",
            "Matching fund\u2019s portfolio with its investment objective An investor buying into a scheme is essentially buying into its portfolio.",
            "Most AMCs share the portfolio of all their schemes on their website on a monthly basis.",
            "Experienced researchers can also identify how true the fund manager is, to the promised investment style."
          ],
          "formulas": []
        },
        {
          "code": "12.5",
          "subchapterNumber": 5,
          "title": "Selecting options in Mutual Fund schemes",
          "pageRange": "Pages 309\u2013310",
          "videoUrl": "/videos/nism-vd/ch12_sub12_5.mp4",
          "durationSeconds": 59,
          "subTopics": [],
          "keyPoints": [
            "Re-purchase transactions are treated as a sale of units by the investor.",
            "Therefore, there can be an element of capital gain (or capital loss), if the re-purchase price is higher (or lower) than the cost of acquiring those units.",
            "Some investors may like to book such a capital gain (or capital loss) to set it off against some other capital loss (or capital gain), where such set off is permitted.",
            "The broad set-off rules, including the differential treatment of long term and short term, were discussed earlier.",
            "Investors should understand the broad parameters, before taking decisions based on the ranking/rating of any agency."
          ],
          "formulas": []
        },
        {
          "code": "12.6",
          "subchapterNumber": 6,
          "title": "Do\u2019s and Don\u2019ts while selecting Mutual Fund schemes",
          "pageRange": "Pages 310\u2013329",
          "videoUrl": "/videos/nism-vd/ch12_sub12_6.mp4",
          "durationSeconds": 64,
          "subTopics": [],
          "keyPoints": [
            "While selecting the mutual fund schemes, there are few things that a mutual fund distributor must keep in mind.",
            "Some of them are listed below: Ensuring suitability SEBI regulation on Fraudulent and Unfair Trade Practices also apply to sale of mutual fund units.",
            "In order to comply with this regulation, the distributor is required to ensure the scheme\u2019s suitability to the investor\u2019s needs and situation.",
            "Sticking to investor\u2019s asset allocation As discussed earlier in the chapter, the asset allocation for the investor is based on the investor\u2019s situation and goals.",
            "Therefore, it is a prudent approach to keep the asset allocation at the core of selection of schemes sold to the investor."
          ],
          "formulas": []
        }
      ]
    },
    {
      "chapterNumber": 13,
      "moduleNumber": 2,
      "moduleTitle": "Module 2: Equity Derivatives",
      "title": "Basics Of Derivatives",
      "weightageMarks": 10,
      "subchapters": [
        {
          "code": "13.1",
          "subchapterNumber": 1,
          "title": "Basics of Derivatives",
          "pageRange": "Page 329",
          "videoUrl": "/videos/nism-vd/ch13_sub13_1.mp4",
          "durationSeconds": 45,
          "subTopics": [],
          "keyPoints": [
            "A derivative is a contract or a product whose value is derived from the value of some other asset known as the underlying.",
            "Derivatives are based on a wide range of underlying assets.",
            "Accounting standards impose more qualifications for derivatives.",
            "For example, Indian AS 109 require the following three criteria to be satisfied for financial derivatives.",
            "The underlying is the raw material and derivative is the finished product."
          ],
          "formulas": []
        },
        {
          "code": "13.2",
          "subchapterNumber": 2,
          "title": "Derivatives Market \u2013 History & Evolution",
          "pageRange": "Pages 329\u2013330",
          "videoUrl": "/videos/nism-vd/ch13_sub13_2.mp4",
          "durationSeconds": 56,
          "subTopics": [],
          "keyPoints": [
            "The history of derivatives may be mapped back to several centuries.",
            "Late 17th Century-In Japan at Dojima, near Osaka, a futures market in rice was developed to protect rice producers from bad weather or warfare.",
            "In 1848, The Chicago Board of Trade (CBOT) facilitated trading of forward contracts on various commodities.",
            "In 1865, the CBOT went a step further and listed the first \u201cexchange traded\u201d derivative contract in the US.",
            "These contracts were called \u201cfutures contracts\u201d."
          ],
          "formulas": []
        },
        {
          "code": "13.3",
          "subchapterNumber": 3,
          "title": "Indian Derivatives Market",
          "pageRange": "Pages 330\u2013332",
          "videoUrl": "/videos/nism-vd/ch13_sub13_3.mp4",
          "durationSeconds": 55,
          "subTopics": [],
          "keyPoints": [
            "As the initial step towards introduction of derivatives trading in India, SEBI set up a 24 \u2013 member committee under the Chairmanship of Dr. L.",
            "Gupta on November 18, 1996 to develop appropriate regulatory framework for derivatives trading in India.",
            "Subsequently, SEB I set up a group in June 1998 under the Chairmanship of Prof.",
            "Varma, to recommend measures for risk containment in derivatives market in India.",
            "In March 2000, the government repealed a three-decade - old notification, which prohibited forward trading in securities."
          ],
          "formulas": []
        },
        {
          "code": "13.4",
          "subchapterNumber": 4,
          "title": "Market Participants",
          "pageRange": "Pages 332\u2013333",
          "videoUrl": "/videos/nism-vd/ch13_sub13_4.mp4",
          "durationSeconds": 56,
          "subTopics": [],
          "keyPoints": [
            "There are broadly three types of participants in the derivatives market-hedgers, traders (also called speculators) and arbitrageurs.",
            "An individual may play different roles in different market circumstances.",
            "Hedgers face risk associated with the prices of underlying assets and use derivatives to reduce their risk.",
            "Arbitrageurs Arbitrage is a deal that produces profit by exploiting a price difference in a product in two different markets.",
            "Arbitrage or iginates when a trader purchases an asset cheaply in one location and simultaneously arranges to sell it at a higher price in another location."
          ],
          "formulas": []
        },
        {
          "code": "13.5",
          "subchapterNumber": 5,
          "title": "Types of Derivatives Market",
          "pageRange": "Pages 333\u2013334",
          "videoUrl": "/videos/nism-vd/ch13_sub13_5.mp4",
          "durationSeconds": 56,
          "subTopics": [],
          "keyPoints": [
            "In the modern world, a huge variety of derivatives products are available.",
            "A few complex products are constructed on simple building blocks like forwards, futures, options and swaps to cater to the specific requirements of customers.",
            "The over-the - counter market is not a physical marketplace but a collection of broker-dealers scattered across the country.",
            "The main idea of the market is more a way of doing business than a place.",
            "Buying and selling of contracts are matched through negotiated bidding process over a network of telephone or electronic media that link thousands of intermediaries."
          ],
          "formulas": []
        },
        {
          "code": "13.6",
          "subchapterNumber": 6,
          "title": "Significance of Derivatives",
          "pageRange": "Pages 334\u2013335",
          "videoUrl": "/videos/nism-vd/ch13_sub13_6.mp4",
          "durationSeconds": 54,
          "subTopics": [],
          "keyPoints": [
            "For example, an investor may purchase a derivative contract whose value moves in the opposite direction to the value of an asset the investor owns.",
            "In this way, profits in the derivative contract may offset losses in the underlying asset.",
            "Prices of derivative instruments such as futures and forwards can be used to determine what the market expects future spot prices to be.",
            "In most cases, the information is accurate and reliable.",
            "Thus, the futures and forwards markets are especially helpful in price discovery mechanism."
          ],
          "formulas": []
        },
        {
          "code": "13.7",
          "subchapterNumber": 7,
          "title": "Various risks faced by the participants in derivatives",
          "pageRange": "Pages 335\u2013337",
          "videoUrl": "/videos/nism-vd/ch13_sub13_7.mp4",
          "durationSeconds": 67,
          "subTopics": [],
          "keyPoints": [
            "A market participant should therefore carefully consider whether such trading is suitable for him/her based on these parameters.",
            "Market participants, who trade in derivatives are advised to carefully read the Model Risk Disclosure Document, given by the broker to his clients at the time of signing agreement.",
            "A Model Risk Disclosure Document is issued by the members of Exchanges and contains important information on trading in Equities and F&O Segments of exchanges.",
            "All prospective participants should read this document before trading on Capital Market/Cash Segment or F&O segment of the Exchanges.",
            "Mastery of Section 13.7 supports compliant client advisory and risk disclosure workflows."
          ],
          "formulas": []
        }
      ]
    },
    {
      "chapterNumber": 14,
      "moduleNumber": 2,
      "moduleTitle": "Module 2: Equity Derivatives",
      "title": "Understanding The Index",
      "weightageMarks": 5,
      "subchapters": [
        {
          "code": "14.1",
          "subchapterNumber": 1,
          "title": "Introduction to an Index",
          "pageRange": "Page 337",
          "videoUrl": "/videos/nism-vd/ch14_sub14_1.mp4",
          "durationSeconds": 64,
          "subTopics": [],
          "keyPoints": [
            "An index is a statistical indicator that measures changes in the economy in general or specific areas.",
            "In case of financial markets, an index is a portfolio of securities that represent a particular market or a portion of a market.",
            "Each index has its own calculation methodology and usually is expressed in terms of a change from a base value.",
            "Thus, the percentage change is more important than the actual numeric value.",
            "Financial indices are created to measure price movement of stocks, bonds, T - bills and other type of financial securities."
          ],
          "formulas": [
            "Index Value = (Current Market Capitalisation \u00f7 Base Market Capitalisation) \u00d7 Base Index Value"
          ]
        },
        {
          "code": "14.2",
          "subchapterNumber": 2,
          "title": "Significance of the stock index",
          "pageRange": "Page 337",
          "videoUrl": "/videos/nism-vd/ch14_sub14_2.mp4",
          "durationSeconds": 69,
          "subTopics": [],
          "keyPoints": [
            "A stock index is an indicator of the performance of the overall market or a particular sector.",
            "It is used as an underlying for financial application of derivatives \u2013 Various products in OTC and exchange traded markets are based on indices as the underlying asset.",
            "Intermediaries must apply significance of the stock index rules in strict accordance with SEBI and Exchange circulars.",
            "Candidates should verify numerical conventions, settlement rules, and disclosures across Pages 337\u2013337.",
            "Mastery of Section 14.2 supports compliant client advisory and risk disclosure workflows."
          ],
          "formulas": [
            "Free-Float Market Cap = Shares Outstanding \u00d7 Price \u00d7 Investible Weight Factor (IWF)"
          ]
        },
        {
          "code": "14.3",
          "subchapterNumber": 3,
          "title": "Types of Stock Market Indices",
          "pageRange": "Pages 337\u2013341",
          "videoUrl": "/videos/nism-vd/ch14_sub14_3.mp4",
          "durationSeconds": 87,
          "subTopics": [],
          "keyPoints": [
            "Depending upon their methodology, they can be classified as under: Market capitalization weighted index In this method of calculation, each stock is given a weight according to its market capitalization.",
            "So higher the market capitalization of a constituent, higher is its weight in the index.",
            "Market capitalization is the market value of a company, calculated by multiplying the total number of shares outstanding to its current market price.",
            "For example, ABC company with 5,00,00,000 shares outstanding and a share price of Rs 120 per share will have market capitalization of 5,00,00,000 x 120 = Rs 6,00,00,00,000 i.e., 600 Crores.",
            "With the change in market prices, the market capitalization of these stocks increases from Rs.18,800 lakhs to Rs.42,500 lakhs."
          ],
          "formulas": [
            "Free-Float Index = (Current Index Free-Float Market Cap \u00f7 Base Free-Float Market Cap) \u00d7 Base Index Value"
          ]
        },
        {
          "code": "14.4",
          "subchapterNumber": 4,
          "title": "Attributes of an Index",
          "pageRange": "Pages 341\u2013342",
          "videoUrl": "/videos/nism-vd/ch14_sub14_4.mp4",
          "durationSeconds": 76,
          "subTopics": [],
          "keyPoints": [
            "A good market index should have following a ttributes: \u2022 It should reflect the market behaviour.",
            "Impact Cost Liquidity in the context of stock market means a market where large orders are executed without moving the prices.",
            "The order book of a stock at a point in time is as follows: Buy Sell Sr.",
            "No. Quantity Price (in Rs.) Price (in Rs.) Quantity Sr.",
            "No. 1 1000 4.00 4.50 2000 5 2 1000 3.90 4.55 1000 6 3 2000 3.80 4.70 500 7 4 1000 3.70 4.75 100 8 In the order book given above, there are four buy orders and four sell orders."
          ],
          "formulas": [
            "Impact Cost (%) = ((Actual Execution Price \u2212 Ideal Mid-Point Price) \u00f7 Ideal Mid-Point Price) \u00d7 100"
          ]
        },
        {
          "code": "14.5",
          "subchapterNumber": 5,
          "title": "Index management",
          "pageRange": "Pages 342\u2013344",
          "videoUrl": "/videos/nism-vd/ch14_sub14_5.mp4",
          "durationSeconds": 51,
          "subTopics": [],
          "keyPoints": [
            "Index construction, maintenance and revision process is generally done by specialized agencies.",
            "For instance, BSE indices are managed by Asia Index Pvt Ltd and NSE indices are managed by NSE Indices Limited.",
            "Index Construction A good index is a trade-off between diversification and liquidity.",
            "A well-diversified index reflects the behaviour of the overall market/economy.",
            "While diversification helps in reducing risk, it may not help beyond a point."
          ],
          "formulas": []
        },
        {
          "code": "14.6",
          "subchapterNumber": 6,
          "title": "Major Indices in India",
          "pageRange": "Page 344",
          "videoUrl": "/videos/nism-vd/ch14_sub14_6.mp4",
          "durationSeconds": 68,
          "subTopics": [],
          "keyPoints": [
            "These are some of the popular equity indices in India: \u2022 BSE Sensex \u2022 BSE Sensex Next 50 \u2022 BSE 100 \u2022 BSE 200 \u2022 BSE 500 \u2022 BSE Bankex \u2022 Nifty 50 \u2022 Nifty Next 50 \u2022 Nifty 100 \u2022 Nifty 200 \u2022 Nifty 500 \u2022 Nifty Bank \u2022 SX 40.",
            "Tested under Module 2: Equity Derivatives for conceptual clarity, distributor suitability, and market practice.",
            "Intermediaries must apply major indices in india rules in strict accordance with SEBI and Exchange circulars.",
            "Candidates should verify numerical conventions, settlement rules, and disclosures across Pages 344\u2013344.",
            "Mastery of Section 14.6 supports compliant client advisory and risk disclosure workflows."
          ],
          "formulas": []
        },
        {
          "code": "14.7",
          "subchapterNumber": 7,
          "title": "Application of Indices",
          "pageRange": "Pages 344\u2013347",
          "videoUrl": "/videos/nism-vd/ch14_sub14_7.mp4",
          "durationSeconds": 51,
          "subTopics": [
            "Type of Indices"
          ],
          "keyPoints": [
            "Traditionally, indices were used as a measure to understand the overall direction of the stock market.",
            "These funds invest in index stocks in the proportions in which these stocks exist in the index.",
            "Since the Sensex has 30 shares, the fund will also invest in these 30 companies in the proportion in which they exist in the Sensex.",
            "Index Options and Index Futures are the most popular derivative contracts worldwide.",
            "Index derivatives are useful as a tool to hedge against the market risk."
          ],
          "formulas": []
        }
      ]
    },
    {
      "chapterNumber": 15,
      "moduleNumber": 2,
      "moduleTitle": "Module 2: Equity Derivatives",
      "title": "Introduction To Forwards And Futures",
      "weightageMarks": 15,
      "subchapters": [
        {
          "code": "15.1",
          "subchapterNumber": 1,
          "title": "Introduction to forward contracts",
          "pageRange": "Pages 347\u2013348",
          "videoUrl": "/videos/nism-vd/ch15_sub15_1.mp4",
          "durationSeconds": 57,
          "subTopics": [],
          "keyPoints": [
            "A forward contract is an agreement made directly between two parties to buy or sell an asset on a specific date in the future, at the terms decided today.",
            "Forwards are widely used in commodities, foreign exchange, equity and interest rate markets.",
            "This is a cash market transaction at a price (in this case Rs. 62,130) referred to as spot price.",
            "Now suppose you do not want delivery of the gold on May 11, 2024, but only after 1 month.",
            "You agree to the forward price for 10 grams of gold and go away."
          ],
          "formulas": []
        },
        {
          "code": "15.2",
          "subchapterNumber": 2,
          "title": "Futures contracts",
          "pageRange": "Pages 348\u2013349",
          "videoUrl": "/videos/nism-vd/ch15_sub15_2.mp4",
          "durationSeconds": 54,
          "subTopics": [],
          "keyPoints": [
            "Futures contracts were created to overcome the limitations of forwards.",
            "A futures contract is an agreement made through an organized exchange to buy or sell a fixed amount of a commodity or a financial asset on a future date at an agreed price.",
            "In simple terms, futures are standardised forward contracts that are traded on an exchange.",
            "The clearing corporation associated with the exchange guarantees settlement of these trades.",
            "A trader, who buys futures contract, takes a long position and the one, who sells futures, takes a short position."
          ],
          "formulas": []
        },
        {
          "code": "15.3",
          "subchapterNumber": 3,
          "title": "Contract specifications of futures contracts",
          "pageRange": "Pages 349\u2013353",
          "videoUrl": "/videos/nism-vd/ch15_sub15_3.mp4",
          "durationSeconds": 61,
          "subTopics": [],
          "keyPoints": [
            "The exchange decides all terms and conditions of futures contracts other than the price of the futures contract.",
            "These terms and conditions are known as \u2018contract specifications.",
            "In the above example, the underlying asset is the Nifty 50 index.",
            "In this example, the underlying price is the value of the Nifty index on October 03, 2025 which is 24894.25. Contract multiplier or Contract Size: Futures contracts are traded in lots.",
            "The lot size or contract size for the index and stock futures is determined by the exchange."
          ],
          "formulas": []
        },
        {
          "code": "15.4",
          "subchapterNumber": 4,
          "title": "Some important terminology associated with futures contracts",
          "pageRange": "Pages 353\u2013357",
          "videoUrl": "/videos/nism-vd/ch15_sub15_4.mp4",
          "durationSeconds": 75,
          "subTopics": [],
          "keyPoints": [
            "Basis: The difference between the spot price and the futures price is called basis.",
            "If the futures price is greater than spot price, basis for the asset is negative.",
            "On Oct 03, 2025, spot price < futures price, thus basis for Nifty futures is negative (i.e., 24894.25 \u2013 25006.60 = - 112.35).",
            "Hence, a negative basis reflects the upward expectations about the market and positive basis shows the downward expectation about the market.",
            "In other words, Contango market has negative basis and Backwardation has a positive basis."
          ],
          "formulas": [
            "Fair Futures Price = Spot Price + Cost of Carry (Financing Cost) \u2212 Expected Cash Inflows / Dividends"
          ]
        },
        {
          "code": "15.5",
          "subchapterNumber": 5,
          "title": "Differences between Forwards and Futures",
          "pageRange": "Pages 357\u2013358",
          "videoUrl": "/videos/nism-vd/ch15_sub15_5.mp4",
          "durationSeconds": 53,
          "subTopics": [],
          "keyPoints": [
            "Feature Forward contracts Futures contracts Operational mechanism It is not traded on the exchanges.",
            "Contract specifications Terms of the contracts differ from trade to trade (tailor made contract) according to the need of the participants.",
            "Except the price, all other terms of the contract are already fixed (standardized).",
            "Counter-party risk Exists, but at times gets reduced by a guarantor.",
            "The clearing agency associated with exchange becomes the counter-party to all trades assuring guarantee on their settlement."
          ],
          "formulas": []
        },
        {
          "code": "15.6",
          "subchapterNumber": 6,
          "title": "Payoff Charts for Futures contracts",
          "pageRange": "Pages 358\u2013360",
          "videoUrl": "/videos/nism-vd/ch15_sub15_6.mp4",
          "durationSeconds": 56,
          "subTopics": [],
          "keyPoints": [
            "Payoff Charts Payoff on a position is the likely profit/loss that would accrue to a market participant with change in the price of the underlying asset at expiry.",
            "The payoff diagram is a graphical representation showing the price of the underlying asset on the X - axis and profits/losses on the Y - axis.",
            "Payoff charts for futures In case of futures contracts, long as well as short position has unlimited profit or loss potential.",
            "This results into linear payoffs for futures contracts.",
            "The X Axis has the market price of the underlying at expiry."
          ],
          "formulas": []
        },
        {
          "code": "15.7",
          "subchapterNumber": 7,
          "title": "Futures pricing",
          "pageRange": "Pages 360\u2013365",
          "videoUrl": "/videos/nism-vd/ch15_sub15_7.mp4",
          "durationSeconds": 67,
          "subTopics": [],
          "keyPoints": [
            "Pricing of a futures contract depends on the characteristics of underlying asset.",
            "There is no single way to price futures contracts because different assets have different demand and supply patterns, different characteristics and cash flow patterns.",
            "This makes it difficult to design a single methodology for calculation of prices of futures contracts.",
            "Market participants use different models for pricing futures.",
            "Here, our discussion is limited to only two popular models of futures pricing-Cost of Carry model and Expectations model."
          ],
          "formulas": [
            "Cost-of-Carry Parity: F = S \u00d7 (1 + r \u2212 q)^t  (or Continuous: F = S \u00d7 e^((r \u2212 q) \u00d7 T))"
          ]
        },
        {
          "code": "15.8",
          "subchapterNumber": 8,
          "title": "Price discovery and convergence of cash and futures prices on the expiry",
          "pageRange": "Pages 365\u2013366",
          "videoUrl": "/videos/nism-vd/ch15_sub15_8.mp4",
          "durationSeconds": 59,
          "subTopics": [],
          "keyPoints": [
            "It is important to understand what the expectations hypothesis means.",
            "This results in price discovery of spot index at a specific point in time.",
            "Thus, the futures prices are essentially expected spot price of the underlying asset, at the maturity of the futures contract.",
            "Accordingly, both futures and spot prices converge at the maturity of futures contract, as at that point in time there cannot be any difference between these two prices.",
            "This is the reason why all futures contracts on expiry settle at the underlying cash market price."
          ],
          "formulas": []
        },
        {
          "code": "15.9",
          "subchapterNumber": 9,
          "title": "Uses of futures",
          "pageRange": "Pages 366\u2013375",
          "videoUrl": "/videos/nism-vd/ch15_sub15_9.mp4",
          "durationSeconds": 72,
          "subTopics": [],
          "keyPoints": [
            "Role of different participants in derivatives markets The participants in the derivatives markets can be categorized as hedgers, speculators and arbitrageurs.",
            "Another example could be that of an investor with a diversified equity portfolio, who wants to protect his portfolio from any temporary correction in the stock market.",
            "Such an investor could sell index futures for this purpose.",
            "Speculato rs/Traders Futures contracts are very well suited to trading on the prices of financial assets and commodities.",
            "It is much less expensive to create a speculative position using futures than by actually trading the underlying asset."
          ],
          "formulas": [
            "Portfolio Beta Hedge Contracts = (Portfolio Value \u00d7 Target Portfolio Beta) \u00f7 (Futures Index Level \u00d7 Lot Multiplier)"
          ]
        }
      ]
    },
    {
      "chapterNumber": 16,
      "moduleNumber": 2,
      "moduleTitle": "Module 2: Equity Derivatives",
      "title": "Introduction To Options",
      "weightageMarks": 13,
      "subchapters": [
        {
          "code": "16.1",
          "subchapterNumber": 1,
          "title": "Basics of options",
          "pageRange": "Pages 375\u2013378",
          "videoUrl": "/videos/nism-vd/ch16_sub16_1.mp4",
          "durationSeconds": 70,
          "subTopics": [],
          "keyPoints": [
            "As seen in earlier section, forward/futures contract is a commitment to buy/sell the underlying and has a linear payoff, which indicates unlimited losses and profits.",
            "Accordingly, options have emerged as a financial instrument, as they allow unlimited profits on buying or selling of the underlying asset with a provision of restricting the losses.",
            "An option is a contract that gives the holder of the option the right, but not an obligation, to buy or sell the underlying asset on or before a stated date/day, at a predetermined price.",
            "This right can be bought for a price known as the option premium.",
            "The party taking a long position i.e., buying the option is called buyer/ holder of the option and the party taking a short position i.e., selling the option is called the seller/ writer of the option."
          ],
          "formulas": []
        },
        {
          "code": "16.2",
          "subchapterNumber": 2,
          "title": "Contract specifications of exchange-traded options",
          "pageRange": "Pages 378\u2013380",
          "videoUrl": "/videos/nism-vd/ch16_sub16_2.mp4",
          "durationSeconds": 69,
          "subTopics": [],
          "keyPoints": [
            "Just as in the case of exchange-traded futures, the exchange decides all terms and conditions (except the option premium) for all exchange-traded index and stock options.",
            "The common contract specifications are discussed below: Contract size or Lot size: Contract size is the number of units of the underlying asset in a contract.",
            "The contract size is different for option contracts on different stocks and indices.",
            "Contract trading cycle /Contract Period: This is the period over which the option contract is traded.",
            "For stock options tenor of the contract is same as the stock futures contract as specified in section 3.3. Option contracts on individual stocks traded on the NSE follow a three-month trading cycle."
          ],
          "formulas": []
        },
        {
          "code": "16.3",
          "subchapterNumber": 3,
          "title": "Moneyness of an option",
          "pageRange": "Pages 380\u2013381",
          "videoUrl": "/videos/nism-vd/ch16_sub16_3.mp4",
          "durationSeconds": 54,
          "subTopics": [],
          "keyPoints": [
            "Options can be classified into three categories, viz., in-the - money, at-the - money and out-of - the-money options.",
            "In-the - money (ITM) option: This option would give the option holder a positive cash flow, if it were exercised immediately.",
            "A call option is said to be ITM, when spot price is higher than strike price.",
            "A put option is said to be ITM when spot price is lower than strike price.",
            "At - the-money (ATM) option: At-the - money option would lead to zero cash flow if it were exercised immediately."
          ],
          "formulas": []
        },
        {
          "code": "16.4",
          "subchapterNumber": 4,
          "title": "Intrinsic value and time value of an option",
          "pageRange": "Page 381",
          "videoUrl": "/videos/nism-vd/ch16_sub16_4.mp4",
          "durationSeconds": 67,
          "subTopics": [],
          "keyPoints": [
            "The option premium, defined above, consists of two components-intrinsic value and time value.",
            "The intrinsic value of an option refers to the amount by which the option is in-the - money i.e., the amount an option buyer will realize, before adjusting for premium paid, if he exercises the option instantly.",
            "Therefore, only in-the - money options have intrinsic value whereas at-the - money and out-of - the-money options have zero intrinsic value.",
            "The intrinsic value of an option can never be negative because an option holder is not bound to exercise an option if such exercise will result in a loss to him.",
            "For a call option which is in-the - money, the intrinsic value is the excess of spot price (S) over the exercise price (X)."
          ],
          "formulas": []
        },
        {
          "code": "16.5",
          "subchapterNumber": 5,
          "title": "Payoff Charts for Options",
          "pageRange": "Pages 381\u2013388",
          "videoUrl": "/videos/nism-vd/ch16_sub16_5.mp4",
          "durationSeconds": 59,
          "subTopics": [],
          "keyPoints": [
            "Long option Buyer of an option is said to be \u201clong the option\u201d.",
            "As described above, he/she would have a right and no obligation with regard to buying/ selling the underlying asset in the contract.",
            "When you are long an equity option contract: \u2022 You have the right to exercise that option.",
            "Short option Seller of an option is said to be \u201cshort the option\u201d.",
            "When you are short (i.e., the writer of) an equity option contract: \u2022 Your maximum pro fit is the premium received."
          ],
          "formulas": [
            "Option Contract Value = Strike Price \u00d7 Market Lot Size   |   Buyer Max Loss = Option Premium Paid"
          ]
        },
        {
          "code": "16.6",
          "subchapterNumber": 6,
          "title": "Distinction between futures and options contracts",
          "pageRange": "Pages 388\u2013389",
          "videoUrl": "/videos/nism-vd/ch16_sub16_6.mp4",
          "durationSeconds": 74,
          "subTopics": [],
          "keyPoints": [
            "For example, the loss incurred by the buyer of a call option on a stock is limited to the purchase price of the option, when the stock price declines.",
            "In contrast to this, futures have symmetric risk exposures (symmetric payoff).",
            "In our examples above (long call and long put), we have seen that the premium paid (i.e., Rs 4750 for long call and Rs 7500 for long put) was only a small percentage of the contract value (Rs 875000 in both cases).",
            "Due to this leverage, a trader can see large percentage gains from comparatively small, favourable percentage moves in the underlying equity.",
            "If the underlying price does not rise/fall as anticipated during the lifetime of the option, leverage can magnify the trader\u2019s percentage loss."
          ],
          "formulas": []
        },
        {
          "code": "16.7",
          "subchapterNumber": 7,
          "title": "Basics of Option Pricing and Option Greeks",
          "pageRange": "Pages 389\u2013393",
          "videoUrl": "/videos/nism-vd/ch16_sub16_7.mp4",
          "durationSeconds": 61,
          "subTopics": [],
          "keyPoints": [
            "The answer lies in understanding what affects options.",
            "Prices are never fixed by stock exchanges or SEBI or anybody for that matter.",
            "In fact, price discovery is a very critical and basic component of markets.",
            "Stock exchanges only provide a platform where buyers and sellers meet, and SEBI\u2019s role is to ensure smooth functioning of our markets.",
            "Any option\u2019s value increases or decreases depending upon different variables."
          ],
          "formulas": [
            "Delta = \u0394 Option Premium \u00f7 \u0394 Underlying Price   |   Gamma = \u0394 Delta \u00f7 \u0394 Underlying Price"
          ]
        },
        {
          "code": "16.8",
          "subchapterNumber": 8,
          "title": "Option Pricing Models",
          "pageRange": "Pages 393\u2013395",
          "videoUrl": "/videos/nism-vd/ch16_sub16_8.mp4",
          "durationSeconds": 69,
          "subTopics": [],
          "keyPoints": [
            "There are various option pricing models which traders use to arrive at the right value of the option.",
            "This is a very accurate model as it is iterative, but its implementation is complex and time consuming.",
            "The Black & Scholes Model The Black & Scholes model was published in 1973 by Fisher Black and Myron Scholes.",
            "Un like the binomial model, it does not rely on calculation by iteration.",
            "European-Style Options: The model is strictly for European options, which can only be exercised at the expiration date."
          ],
          "formulas": [
            "Black-Scholes (No Dividend): Call C = S\u00b7N(d\u2081) \u2212 X\u00b7e^(\u2212rT)\u00b7N(d\u2082)   |   Put P = X\u00b7e^(\u2212rT)\u00b7N(\u2212d\u2082) \u2212 S\u00b7N(\u2212d\u2081)"
          ]
        },
        {
          "code": "16.9",
          "subchapterNumber": 9,
          "title": "Implied volatility of an option",
          "pageRange": "Pages 395\u2013396",
          "videoUrl": "/videos/nism-vd/ch16_sub16_9.mp4",
          "durationSeconds": 59,
          "subTopics": [],
          "keyPoints": [
            "As seen in the earlier section, the volatility of the underlying asset is one of the most import ant factors affecting the price of the option.",
            "One way of measuring volatility is by measuring the percentage price changes in the underlying asset over a historical period.",
            "For instance, we can take the weekly percentage changes in Nifty over the past one year and compute the standard deviation of these weekly price changes.",
            "This will tell us how volatile Nifty was over the past year.",
            "Market participants are more interested in finding out how volatile the stock is expected to be over the remaining life of the option."
          ],
          "formulas": []
        },
        {
          "code": "16.10",
          "subchapterNumber": 10,
          "title": "Analysis of options from the perspectives of buyer and seller",
          "pageRange": "Pages 396\u2013403",
          "videoUrl": "/videos/nism-vd/ch16_sub16_10.mp4",
          "durationSeconds": 68,
          "subTopics": [],
          "keyPoints": [
            "An important decision that a trader needs to make is which option he should trade: in-the - money, at-the - money or out-of - the-money.",
            "Among other things, a trader must also consider the premium of these three options in order to make an educated decision.",
            "As discussed earlie r, there are two components in the option premium \u2013 intrinsic value and time value.",
            "In case of at-the - money or out-of - the-money options, there is no intrinsic value but only time value.",
            "Hence, these options remain cheaper compared to in-the - money options."
          ],
          "formulas": [
            "Option Premium = Intrinsic Value + Time Value   (Call IV = max(0, Spot \u2212 Strike); Put IV = max(0, Strike \u2212 Spot))"
          ]
        }
      ]
    },
    {
      "chapterNumber": 17,
      "moduleNumber": 2,
      "moduleTitle": "Module 2: Equity Derivatives",
      "title": "Strategies Using Equity Futures And Equity Options",
      "weightageMarks": 9,
      "subchapters": [
        {
          "code": "17.1",
          "subchapterNumber": 1,
          "title": "Futures contracts for hedging, speculation and arbitrage",
          "pageRange": "Pages 403\u2013411",
          "videoUrl": "/videos/nism-vd/ch17_sub17_1.mp4",
          "durationSeconds": 61,
          "subTopics": [],
          "keyPoints": [
            "Derivative instruments such as futures and options were primarily created for managing risk.",
            "In Unit 3 we saw how stock and index futures contracts can be used for mitigating the risk of a single stock or a portfolio of stocks.",
            "We saw that an investor may take a \u2018long hedge\u2019 or a \u2018short hedge\u2019 using futures.",
            "Long hedge using stock futures: A long hedge using stock futures is taken to hedge the price risk of a planned future purchase of a stock.",
            "Consider that you want to buy 1500 shares of ABC Ltd. The shares are traded at Rs.455 today, i.e. May 10, 20XX."
          ],
          "formulas": []
        },
        {
          "code": "17.2",
          "subchapterNumber": 2,
          "title": "Use of Options for Trading and Hedging",
          "pageRange": "Pages 411\u2013432",
          "videoUrl": "/videos/nism-vd/ch17_sub17_2.mp4",
          "durationSeconds": 58,
          "subTopics": [],
          "keyPoints": [
            "Trading strategies using options: The most common trading strategies using options include spreads, straddles and strangles.",
            "Spreads involve combining options on the same underlying and of same type (call/ put) but with different strikes and maturities.",
            "Further, these can be created either using calls as combination or puts as combination.",
            "So, he takes one long call position with a lower strike price and sells a call option with a higher strike.",
            "As the lower strike call costs more than the premium earned by selling a higher strike call, the position involves a net cash outflow to begin with."
          ],
          "formulas": []
        },
        {
          "code": "17.3",
          "subchapterNumber": 3,
          "title": "Arbitrage using options: Put-Call parity",
          "pageRange": "Pages 432\u2013434",
          "videoUrl": "/videos/nism-vd/ch17_sub17_3.mp4",
          "durationSeconds": 58,
          "subTopics": [],
          "keyPoints": [
            "We have seen how it is possible to execute arbitrage strategies whenever the traded price of a futures contract deviates from its fair or theoretical price.",
            "In the same manner, arbitrage is possible whenever the traded price of an option deviates from its fair price.",
            "Such arbitrage is based on an important principle known as \u2018put-call parity\u2019.",
            "It simply states the relationship between calls and puts with the same strike price and time to maturity.",
            "Further, if the traded price of the put option is different from this derived fair price, there is an arbitrage opportunity to make a risk-free profit."
          ],
          "formulas": []
        },
        {
          "code": "17.4",
          "subchapterNumber": 4,
          "title": "Delta-hedging",
          "pageRange": "Pages 434\u2013435",
          "videoUrl": "/videos/nism-vd/ch17_sub17_4.mp4",
          "durationSeconds": 64,
          "subTopics": [],
          "keyPoints": [
            "Hence, if the delta of a call option is 0.6, it means that a change of Rs 1 in the underlying stock price will lead to a change of Rs 0.60 in the price of the option.",
            "Option traders use the concept of delta to hedge their portfolio of option positions.",
            "Suppose that a stock is trading at Rs.100 and a trader takes a short posit ion in 10 ATM call options on this stock.",
            "Assume that the options have a lot size of 50. Now suppose that the delta of this call option is 0.50. It means that a one rupee change in the stock price will cause the call price to change by 50 paise.",
            "To hedge this risk, the trader must go long in the underlying stock."
          ],
          "formulas": []
        },
        {
          "code": "17.5",
          "subchapterNumber": 5,
          "title": "Interpreting open interest and put-call ratio for trading strategies",
          "pageRange": "Pages 435\u2013442",
          "videoUrl": "/videos/nism-vd/ch17_sub17_5.mp4",
          "durationSeconds": 77,
          "subTopics": [
            "New Formulation of Open Interest (OI)",
            "Put Call Ratio",
            "Volatility Index"
          ],
          "keyPoints": [
            "Open Interest: This refers to the number of positions that have been opened by market participant sand not yet closed.",
            "For example, if the May index futures contract has an open interest of 2,56,000 contracts, it means that market participants have bought or sold 2,56,000 contracts till date and all these positions are yet to be closed.",
            "Formulation of Open Interest (OI) Open Interest (OI) is now measured at a portfolio level by computing the net Delta-adjusted open positions across futures and options for an underlying.",
            "This will lead to Future markets mirroring underlying markets.",
            "You can recall that the Delta indicates the sensitivity of a derivative\u2019s price movement relative to its underlying asset."
          ],
          "formulas": [
            "Futures-Equivalent Open Interest = Options Open Interest \u00d7 Option Delta",
            "Roll Cost (%) = ((Next-Series Futures Price \u2212 Near-Series Futures Price) \u00f7 Near-Series Futures Price) \u00d7 100"
          ]
        }
      ]
    },
    {
      "chapterNumber": 18,
      "moduleNumber": 3,
      "moduleTitle": "Module 3: Interest Rate Derivatives",
      "title": "Introduction To Interest Rate, Interest Rate Instruments And Fixed Income Market",
      "weightageMarks": 6,
      "subchapters": [
        {
          "code": "18.1",
          "subchapterNumber": 1,
          "title": "Understanding the Interest Rate Concept",
          "pageRange": "Pages 442\u2013445",
          "videoUrl": "/videos/nism-vd/ch18_sub18_1.mp4",
          "durationSeconds": 70,
          "subTopics": [
            "Effective Rate",
            "Nominal and Real Interest Rate"
          ],
          "keyPoints": [
            "Debt is a concept of \u201cI owe You\u201d in which the receiver of the favour is willing to return the favour with agreed rate of return for using the favour for the time period.",
            "This \u201c\u0394\u201d is calculated as a percentage or rate of return on the Principal X.",
            "In the above example \u201cR\u201d is the Interest rate which is essentially a charge to the borrower for the use of an asset.",
            "Assets borrowed can include cash, consumer goods, vehicles, property, etc. Interest rates apply to most lending or borrowing transactions.",
            "Businesses take loans to fund capital projects and expand their operations by purchasing fixed and long-term assets such as land, buildings, and machinery."
          ],
          "formulas": [
            "Effective Annual Interest Rate = ((1 + Nominal Rate \u00f7 n) ^ n) \u2212 1"
          ]
        },
        {
          "code": "18.2",
          "subchapterNumber": 2,
          "title": "Fixed Income Securities",
          "pageRange": "Pages 445\u2013446",
          "videoUrl": "/videos/nism-vd/ch18_sub18_2.mp4",
          "durationSeconds": 52,
          "subTopics": [
            "Key Components of Fixed Income Securities are given below:"
          ],
          "keyPoints": [
            "The interest payments are made periodically while the principal invested returns to the investor at maturity.",
            "Bonds / Debentures are the most common form of fixed income securities.",
            "Companies raise capital by issuing fixed income products to investors.",
            "A bond is an investment product that is issued by corporations and governments to raise funds to finance projects and fund operations.",
            "Bonds are mostly comprised of corporate bonds and government bonds and can have various maturities and face value amounts."
          ],
          "formulas": []
        },
        {
          "code": "18.3",
          "subchapterNumber": 3,
          "title": "Type of Fixed Income Securities",
          "pageRange": "Pages 446\u2013454",
          "videoUrl": "/videos/nism-vd/ch18_sub18_3.mp4",
          "durationSeconds": 58,
          "subTopics": [
            "Classification of fixed income securities based on the Type of Issuer",
            "Government Bonds / Sovereign Bonds / Gilt edged Bonds",
            "Municipal Bonds",
            "Corporate Bonds"
          ],
          "keyPoints": [
            "Agreed annual interest promised by the issuer on the bond is generally referred to as \u201cCoupon\u201d.",
            "A bond is akin to a loan with a maturity and coupon rate paid at various intervals viz. quarterly or half-yearly or annually.",
            "A bond is usually tradable and can change many hands before it matures; whereas a loan usually is not traded or transferred freely.",
            "A loan brings permanent risk to the lender till the loan is repaid but the bond holder can transfer his risk to other risk takers through efficient pricing mechanism.",
            "Here we will discuss in brief few important classifications of bonds based on their inherent features."
          ],
          "formulas": []
        },
        {
          "code": "18.4",
          "subchapterNumber": 4,
          "title": "Equity Securities v/s Debt Securities",
          "pageRange": "Pages 454\u2013456",
          "videoUrl": "/videos/nism-vd/ch18_sub18_4.mp4",
          "durationSeconds": 57,
          "subTopics": [],
          "keyPoints": [
            "Equity securities/shares indicate ownership in the company whereas debt securities indicate a loan to the company.",
            "Equity securities do not have a maturity date whereas debt securities typically have a maturity date.",
            "Equity securities have variable returns in the form of dividends and capital gains where as debt securities have a predefined return in the form of interest payments.",
            "Equity shareholders are entitled to voting rights whereas debt securities do not hold such rights.",
            "In the event of liquidation of company debt securities have higher preference and equities will have last preference."
          ],
          "formulas": []
        },
        {
          "code": "18.5",
          "subchapterNumber": 5,
          "title": "Concept of risk-free interest rate",
          "pageRange": "Pages 456\u2013457",
          "videoUrl": "/videos/nism-vd/ch18_sub18_5.mp4",
          "durationSeconds": 60,
          "subTopics": [],
          "keyPoints": [
            "Debt Securities are also known as fixed income securities as typically they have fixed tenor (life) and fixed cash flows.",
            "It should be noted that fixed-income security does not mean fixed-return security.",
            "It merely means that the timing of cash flows (and in certain cases, the size of cash flows, too) is fixed and known in advance.",
            "For example, consider a 7-year bond that pays 9% per annum interest and issued by a company.",
            "The 9% per annum interest is not the guaranteed return for the following reasons: 1. Credit risk: The Company may not be able to pay interest and principal as per schedule."
          ],
          "formulas": []
        },
        {
          "code": "18.6",
          "subchapterNumber": 6,
          "title": "Term Structure of Interest Rates",
          "pageRange": "Pages 457\u2013462",
          "videoUrl": "/videos/nism-vd/ch18_sub18_6.mp4",
          "durationSeconds": 62,
          "subTopics": [
            "Term Structure of Rates: Shifts"
          ],
          "keyPoints": [
            "First, the rate depends on the term (or tenor) of borrowing/lending period.",
            "Though the periods can be many, the market quotes rates only for \u201cstandard\u201d terms/tenors, which are as follows in money and bond market.",
            "Money market: Overnight (ON), 1 - week (1W), 2 - week (2W), 1 - month (1M) to 1-year (1Y) at the interval of a month.",
            "Bond Market: 2Y, 5Y, 7Y, 10Y, 15Y, 20Y, 25Y, 30Y and 40Y.",
            "Second, even for the same term, the rate differs from borrower to borrower because the credit risk is priced and incorporated into the transaction rate."
          ],
          "formulas": []
        },
        {
          "code": "18.7",
          "subchapterNumber": 7,
          "title": "Conversion of Rate into Amount",
          "pageRange": "Pages 462\u2013466",
          "videoUrl": "/videos/nism-vd/ch18_sub18_7.mp4",
          "durationSeconds": 75,
          "subTopics": [
            "Simple Interest (SI) and Compound Interest (CI)",
            "Single Period Investment",
            "Multi-period Investment:",
            "Day count fraction (or day count basis)"
          ],
          "keyPoints": [
            "The market practice is to always quote interest rate as percentage per annum, but in the settlement of transaction, the interest rate is converted into interest amount.",
            "The conversion requires the following parameters to be specified: payment frequency, compounding frequency, day count fraction.",
            "Interest (SI) and Compound Interest (CI) Simple interest is basically an interest rate without any reinvestment option.",
            "Under compound interest, the money received at various points of time is reinvested to earn a higher effective rate of return.",
            "So, in effect, the simple interest rate remains static from year to year whereas the compound interest rate increases over each year."
          ],
          "formulas": [
            "Future Value (Compounded): FV = PV \u00d7 (1 + r)^n   |   Present Value: PV = FV \u00f7 (1 + r)^n"
          ]
        },
        {
          "code": "18.8",
          "subchapterNumber": 8,
          "title": "Accrued Interest",
          "pageRange": "Pages 466\u2013468",
          "videoUrl": "/videos/nism-vd/ch18_sub18_8.mp4",
          "durationSeconds": 53,
          "subTopics": [],
          "keyPoints": [
            "Accrued interest is a market practice peculiar to bond market.",
            "Accrued interest applies only when a bond is a coupon bond (or any other instrument for which coupon for the current interest period is known).",
            "For the secondary market trades of such bonds, there are two prices.",
            "Dirty price is always higher than the clean price by the amount of accrued interest.",
            "In other words, dirty price is clean price plus accrued interest."
          ],
          "formulas": [
            "Dirty Price = Clean Price + Accrued Interest Since Last Coupon Payment"
          ]
        },
        {
          "code": "18.9",
          "subchapterNumber": 9,
          "title": "Spot Rate (Zero Rate) and Holding Period Return",
          "pageRange": "Pages 468\u2013470",
          "videoUrl": "/videos/nism-vd/ch18_sub18_9.mp4",
          "durationSeconds": 68,
          "subTopics": [],
          "keyPoints": [
            "Return on investment is the most important measure of performance.",
            "The third term, deducting unity from the \u201cper compounding period\u201d growth factor, converts it from growth factor to growth rate.",
            "The four th term, C, converts the \u201cper compounding period\u201d growth rate into annualized compounded growth rate, which is how the return is expressed.",
            "Using the same example of Rs 100 resulting into Rs 150 after three years, the return measure with different compound ing frequency is: With annual compounding: = 14.4714%.",
            "For zero-coupon securities (i.e. discount instruments), it is possible to readily compute the true return or zero rate because there are no interim cash flows."
          ],
          "formulas": []
        },
        {
          "code": "18.10",
          "subchapterNumber": 10,
          "title": "Coupon, Current Yield and Yield-To-Maturity",
          "pageRange": "Pages 470\u2013474",
          "videoUrl": "/videos/nism-vd/ch18_sub18_10.mp4",
          "durationSeconds": 64,
          "subTopics": [
            "Return from Bonds",
            "Coupon Income",
            "Capital Appreciation",
            "Reinvestment income"
          ],
          "keyPoints": [
            "A coupon income is the regular flow of money or return to the investor or lender as promised by the borrower.",
            "Coupon is the promise of the borrower to pay a certain amount of money at regular intervals to the lender during the life of a bond or a note.",
            "In earlier years, bonds issued by Governments or central banks on behalf of sovereign Governments used to be bearer bonds and were repaid on physical presentation of the appropriate instrument.",
            "The coupon used to be fixed for the bearer bonds.",
            "Bond co upons are the biggest source of income for the bond holders."
          ],
          "formulas": [
            "Current Yield = (Annual Coupon Payment \u00f7 Current Bond Market Price) \u00d7 100"
          ]
        },
        {
          "code": "18.11",
          "subchapterNumber": 11,
          "title": "Determining Cash Flow, Yield and Price of Bonds",
          "pageRange": "Pages 474\u2013484",
          "videoUrl": "/videos/nism-vd/ch18_sub18_11.mp4",
          "durationSeconds": 60,
          "subTopics": [
            "Valuing Bonds with Maturities Less Than One Year",
            "Valuing Zero Coupon Bond",
            "Valuing Bonds at Non-Coupon Dates",
            "Spot Rate Bond Price and YTM"
          ],
          "keyPoints": [
            "A bond is valued using known future cash flows.",
            "We will use the above equation to price a bond.",
            "Now the Year 1 Discount Factor would be ( 1 + 8% ) 1 = 0.",
            "This means \u20b91 to be received after 1 year from now would be valued \u20b90.9259 today with 8% current interest rate.",
            "This 3.9927 is arrived using (8%,5) with annual cash flows."
          ],
          "formulas": [
            "Bond Price = \u03a3 [Annual Coupon \u00f7 (1 + YTM)^t] + [Face Value \u00f7 (1 + YTM)^n]"
          ]
        },
        {
          "code": "18.12",
          "subchapterNumber": 12,
          "title": "Risk Measures",
          "pageRange": "Pages 484\u2013495",
          "videoUrl": "/videos/nism-vd/ch18_sub18_12.mp4",
          "durationSeconds": 71,
          "subTopics": [
            "Price Volatility Characteristics of Option Free Fixed Income Securities",
            "Understand the Concept of Duration",
            "Macaulay Duration",
            "Use of duration"
          ],
          "keyPoints": [
            "In earlier sections, we have discussed about various risks associated with Fixed Income Securities.",
            "If the bond is held until maturity, there will be no price risk, liquidity risk because of \u201cpull-to - par\u201d effect of bond price at maturity.",
            "If the bond is a zero-coupon bond, there will be no reinvestment risk because there are no interim cash flows to be reinvested until maturity.",
            "Since most bonds are issued by non-sovereign issu ers and are coupon bonds, all these risks are present in the bond.",
            "We will consider only risk associated with change in interest rate and ignore all other risk."
          ],
          "formulas": [
            "Modified Duration = Macaulay Duration \u00f7 (1 + YTM \u00f7 k)   |   %\u0394Price \u2248 \u2212Modified Duration \u00d7 \u0394Yield"
          ]
        },
        {
          "code": "18.13",
          "subchapterNumber": 13,
          "title": "Role of the Debt Market",
          "pageRange": "Pages 495\u2013496",
          "videoUrl": "/videos/nism-vd/ch18_sub18_13.mp4",
          "durationSeconds": 64,
          "subTopics": [
            "Importance of Debt Markets"
          ],
          "keyPoints": [
            "Financial markets are grouped into three super asset classes: underlying, derivative and structured finance.",
            "The underlying super asset class consists of fundamental assets and there are four of asset classes: money, bond, equity and forex.",
            "Money and bond markets together can be considered as fixed income securities (FIS) market.",
            "A capital market is a financial mar ket in which long-term debt (over a year) or equity-backed securities are bought and sold, in contrast to a money market where short-term fixed income securities are bought and sold.",
            "Debt market and equity market together are called capital market because they constitute the two parts of capital of corporate bodies."
          ],
          "formulas": []
        },
        {
          "code": "18.14",
          "subchapterNumber": 14,
          "title": "Primary and Secondary Debt Market in India",
          "pageRange": "Pages 496\u2013513",
          "videoUrl": "/videos/nism-vd/ch18_sub18_14.mp4",
          "durationSeconds": 66,
          "subTopics": [
            "Primary and Secondary Market of Government Securities",
            "Money Market",
            "Importance of the Call Money Market",
            "Economic Utility of Repo Market"
          ],
          "keyPoints": [
            "The debt market deals in both the Government debt as well as in non-Government debt instruments.",
            "The Reserve Bank of India (RBI) and the Securities and Exchange Board of India (SEBI) are the main regulators in the Indian debt market.",
            "PSU Bonds are popular among investors because of their perceived low risk and Commercial Banks issue short term papers like Certificate of Deposits (CDs) as well as long term bonds to fund their various business needs.",
            "The Reserve Bank of India issues government securities on behalf of the government.",
            "The primary market operations of the Reserve Bank are mainly driven by the objectives of the debt management policy, which is to ensure funding of fiscal deficit from the market in a cost effective manner."
          ],
          "formulas": []
        }
      ]
    },
    {
      "chapterNumber": 19,
      "moduleNumber": 3,
      "moduleTitle": "Module 3: Interest Rate Derivatives",
      "title": "Interest Rate Derivatives",
      "weightageMarks": 2,
      "subchapters": [
        {
          "code": "19.1",
          "subchapterNumber": 1,
          "title": "Derivatives: Definition and Economic Role",
          "pageRange": "Pages 513\u2013516",
          "videoUrl": "/videos/nism-vd/ch19_sub19_1.mp4",
          "durationSeconds": 54,
          "subTopics": [
            "Key Economic Functions of Derivatives:"
          ],
          "keyPoints": [
            "Derivative is something that is derived from another thing called the underlying.",
            "The underlying is independent, and the derivative is dependent on and derived from the underlying.",
            "For example, wheat farmers may wish to sell their harvest at a future date to eliminate the risk of a change in prices by that date.",
            "The price of this derivative is driven by the spot price of wheat which is the \"underlyin g\".",
            "For example, IAS 39 and AS 30 require the following three criteria to be satisfied for financial derivatives."
          ],
          "formulas": []
        },
        {
          "code": "19.2",
          "subchapterNumber": 2,
          "title": "Products in Derivatives Market",
          "pageRange": "Pages 516\u2013521",
          "videoUrl": "/videos/nism-vd/ch19_sub19_2.mp4",
          "durationSeconds": 63,
          "subTopics": [],
          "keyPoints": [
            "As specified earlier, derivatives can be classified into five asset classes: interest rate, credit, equity, forex and commodity.",
            "In each asset class, there are four generic products: forward, futures, swap and option.",
            "We will examine this product with interest rate as asset class.",
            "Interest Rate Derivative (IRD) is a financial derivative contract whose value is derived from one or more interest rates, prices of interest rate instruments, or interest rate indices.",
            "It is a contractual agreement between two parties to buy/sell an underlying asset at a certain future date for a particular price that is pre-decided on the date of contract."
          ],
          "formulas": []
        },
        {
          "code": "19.3",
          "subchapterNumber": 3,
          "title": "Growth Drivers of Derivatives",
          "pageRange": "Pages 521\u2013523",
          "videoUrl": "/videos/nism-vd/ch19_sub19_3.mp4",
          "durationSeconds": 60,
          "subTopics": [
            "Interest Rate Derivatives"
          ],
          "keyPoints": [
            "Over the last three decades, the derivatives market has seen a phenomenal growth.",
            "A large variety of derivative contracts have been launched at exchanges across the world.",
            "Interest rate derivatives are most often used to hedge against interest rate risk, or else to speculate on the direction of future interest rate moves.",
            "Interest rate risk exists in an interest-bearing asset, such as a loan or a bond, due to the possibility of a change in the asset's value resulting from the variability of interest rates.",
            "Interest rate risk management has become very important, and assorted instruments have been developed to deal with interest rate risk."
          ],
          "formulas": []
        },
        {
          "code": "19.4",
          "subchapterNumber": 4,
          "title": "Market Participants in Interest Rate Derivatives Market",
          "pageRange": "Pages 523\u2013524",
          "videoUrl": "/videos/nism-vd/ch19_sub19_4.mp4",
          "durationSeconds": 63,
          "subTopics": [],
          "keyPoints": [
            "There are broadly three types of participants in the derivatives market-hedgers, traders (also called speculators) and Arbitragers.",
            "Interest rate risk exists in an interest-bearing asset, such as a loan or a bond, due to the possibility of a change in the asset's value resulting from the variability of interest rates.",
            "Hedgers face risk associated with the prices of underlying assets and use derivatives to reduce their risk.",
            "Practically everyone has exposure to interest rate or interest rate related instruments.",
            "Hence, all participants can use interest rate derivatives products to hedge or reduce their exposures to interest rates and interest rate instruments."
          ],
          "formulas": []
        },
        {
          "code": "19.5",
          "subchapterNumber": 5,
          "title": "Underlying of Interest Rate Derivatives",
          "pageRange": "Pages 524\u2013526",
          "videoUrl": "/videos/nism-vd/ch19_sub19_5.mp4",
          "durationSeconds": 63,
          "subTopics": [],
          "keyPoints": [
            "According to definition, for IRD underlying can be interest rate or it can be interest rate instrument like government securities, treasury bills, corporate bonds and interest rate indices.",
            "For e.g. derivatives on 10-yr notional Government of India Securities (G-Secs/GOI Bond) Specific debt securities.",
            "For e.g. derivatives on 6.10% GOI 2031 bond Index based on fixed income securities.",
            "As he believes that the interest rate/yield of bond will go down and price of the bond / index will increase.",
            "On the other hand, the party that is selling the bond / index derivatives has a long position in terms of interest rate."
          ],
          "formulas": []
        },
        {
          "code": "19.6",
          "subchapterNumber": 6,
          "title": "OTC versus Exchange-Traded Derivatives",
          "pageRange": "Pages 526\u2013529",
          "videoUrl": "/videos/nism-vd/ch19_sub19_6.mp4",
          "durationSeconds": 71,
          "subTopics": [],
          "keyPoints": [
            "Based on the style in which a transaction is negotiated and settled, the market can be classified into two segments: over-the - counter (OTC) and Exchange.",
            "The trade guarantee is provided by Clearing Corporation becoming a common party, called central coun terparty (CCP), to the buyer and seller through the process of novation, as shown below.",
            "We say that both buyer and seller novated the original trade to Clearing Corporation so that Clearing Corporation becomes the buyer to the seller; and the seller to the buyer.",
            "Due to increased competition between OTC and Exchange markets, the differences between them are slowly fading.",
            "There are electronic communication networks called \u201ce - trading\u201d platforms in OTC market that does the functions of an Exchange for price discovery and trade execution."
          ],
          "formulas": []
        }
      ]
    },
    {
      "chapterNumber": 20,
      "moduleNumber": 3,
      "moduleTitle": "Module 3: Interest Rate Derivatives",
      "title": "Exchange Traded Interest Rate Futures",
      "weightageMarks": 10,
      "subchapters": [
        {
          "code": "20.1",
          "subchapterNumber": 1,
          "title": "Interest Rate Futures",
          "pageRange": "Pages 529\u2013533",
          "videoUrl": "/videos/nism-vd/ch20_sub20_1.mp4",
          "durationSeconds": 59,
          "subTopics": [
            "Futures Terminologies"
          ],
          "keyPoints": [
            "Interest Rate Futures include money market futures also.",
            "For banks, financial institutions and businesses, the exposure to rupee interest rate risk is much more severe than that to currency risk and equity risk.",
            "Accordingly, one would expect that the interest rate derivatives market would be larger than th at for currency and equity derivatives.",
            "The first attempt in June 2003 launched three futures contracts on 91-day Treasury Bill, 6% 10Y notional bond and zero-coupon 10Y notional bond of Government of India.",
            "The launch was not successful, and the contracts were withdrawn soon thereafter."
          ],
          "formulas": []
        },
        {
          "code": "20.2",
          "subchapterNumber": 2,
          "title": "Pay off Charts for Futures Contract",
          "pageRange": "Pages 533\u2013536",
          "videoUrl": "/videos/nism-vd/ch20_sub20_2.mp4",
          "durationSeconds": 58,
          "subTopics": [],
          "keyPoints": [
            "Pay off Charts Pay off on a position is the profit/ loss that would accrue to a market participant with change in the price of the underlying asset at expiry.",
            "The pay-off diagram is graphical representation showing the price of the underlying asset on the X - axis and profits / losses on the Y - axis.",
            "Pay off charts for futures In case of futures contracts, long as well as short position has unlimited profit or loss potential.",
            "This results into linear pay offs for futures contracts.",
            "This potential profit/loss at expiry, when expressed graphically, is known as a payoff chart."
          ],
          "formulas": []
        },
        {
          "code": "20.3",
          "subchapterNumber": 3,
          "title": "Contract Specification of Exchange Traded Interest Rate Futures",
          "pageRange": "Pages 536\u2013543",
          "videoUrl": "/videos/nism-vd/ch20_sub20_3.mp4",
          "durationSeconds": 86,
          "subTopics": [],
          "keyPoints": [
            "As discuss earlier in this chapter, based on RBI and SEBI guidelines, various kinds of interest rate futures have been launched by Exchanges in last two decades.",
            "Currently Exchange traded interest rate futures are part of interest rate derivatives in the currency derivatives segment of the Exchange.",
            "Mode of Settlement Cash Settlement Final Settlement Price Weighted average price of the underlying bond based on the prices during the last two hours of the trading on NDS-OM.",
            "Order will be entered in number of contracts Quotation Interest Rate Base Rate MIBOR OIS rate for the corresponding tenure will be considered to compute base rate on the first day of the contract.",
            "Trading Cycle Three serial monthly contracts & three-quarter end contracts (Mar, Jun, Sep & Dec) Expiry Day Last working day of the month."
          ],
          "formulas": [
            "91-Day T-Bill Futures Quote = 100 \u2212 Futures Discount Yield   |   10-Yr G-Sec IRF Tick = Rs. 0.0025"
          ]
        },
        {
          "code": "20.4",
          "subchapterNumber": 4,
          "title": "Lot Size, Tick Size and Change in Contract Value for each Tick change",
          "pageRange": "Pages 543\u2013544",
          "videoUrl": "/videos/nism-vd/ch20_sub20_4.mp4",
          "durationSeconds": 91,
          "subTopics": [
            "Cash Settled GOI Bond Futures:",
            "91 Day T-Bills Futures",
            "Overnight MIBOR Futures"
          ],
          "keyPoints": [
            "Interest rate futures trading is done in lot size.",
            "The face value and market value are linked by the market price.",
            "For example, if participant buys 5 lots of single bond futures at Rs. 101: Contract value = 5*2000*101 = Rs. 10,10,000. In case of cash settled GOI bond futures tick size is Rs. 0.0025 which is same as underlying market.",
            "Futures One contract denotes interest on notional principal of Rs. 5 crores for one month calculated on 30/365 day basis.",
            "Price quotation is in interest rate and contract value per lot is Quoted Rate * 100 * 411 [Value for 1 basis point: Rs. 411 = (Rs. 5 Crores * 0.01% * 30/365)."
          ],
          "formulas": [
            "91-Day T-Bill IRF Contract Value = 2,000 \u00d7 (100 \u2212 0.25 \u00d7 Yield)   (Face Value = Rs. 2,00,000 per lot)"
          ]
        },
        {
          "code": "20.5",
          "subchapterNumber": 5,
          "title": "Rationale for Introducing Exchange Traded Interest Rate Derivatives in India",
          "pageRange": "Pages 544\u2013545",
          "videoUrl": "/videos/nism-vd/ch20_sub20_5.mp4",
          "durationSeconds": 65,
          "subTopics": [],
          "keyPoints": [
            "Interest rate risk affects not only the financial sector, but also the corporate and household sectors.",
            "As observed in the report on Interest Rate Futures, banks, insurance companies, primary dealers and provident funds bear a major portion of the interest rate risk on account of their exposure to government securities.",
            "As such these entities need a credible institutional hedging mechanism.",
            "In this context, therefore, it is 134 \u201cFisher effect\u201d implies that ceteris paribus, increase inexpected inflation rate leads to an increase in the nominal interest rate.",
            "The IRF was introduced with the objective that is beneficial for the target users."
          ],
          "formulas": []
        },
        {
          "code": "20.6",
          "subchapterNumber": 6,
          "title": "Advantages and Limitations of Future Contracts in Comparison to FRA",
          "pageRange": "Pages 545\u2013547",
          "videoUrl": "/videos/nism-vd/ch20_sub20_6.mp4",
          "durationSeconds": 56,
          "subTopics": [],
          "keyPoints": [
            "Forward contracts are often con fused with futures contracts.",
            "The confusion is primarily because both serve essentially the same economic functions of allocating risk in the probability of future price uncertainty.",
            "In the FRA the underlying is mainly certain benchmark interest rate.",
            "It is a bilateral OTC transaction between two parties.",
            "The party that is borrowing money under the FRA has a long position in terms of interest rate, and the party that is lending money has a short position in terms of interest rate in the FRA."
          ],
          "formulas": []
        },
        {
          "code": "20.7",
          "subchapterNumber": 7,
          "title": "Interest rate futures price computation",
          "pageRange": "Pages 547\u2013554",
          "videoUrl": "/videos/nism-vd/ch20_sub20_7.mp4",
          "durationSeconds": 76,
          "subTopics": [
            "Important Concept",
            "Forward Rate",
            "Financing Cost / Cost of Carry",
            "Computation of price for bond futures"
          ],
          "keyPoints": [
            "Concept 20.7.1.1 Forward Rate A forward rate is an interest rate applicable to a financial transaction that will take place in the future.",
            "In an efficient market, the same returns are received for investment made over one long term or multiple shorter terms by reinvesting the maturity proceeds.",
            "For example, two year returns would be same if invested in a two year bond or by investing in a one year bond and reinvesting again for the subsequent year.",
            "The same logic can be extended for a three year bond also.",
            "Forward rate example: Investor wants to invest INR 1000 for two years."
          ],
          "formulas": [
            "Forward Rate Parity: (1 + S\u2082)\u00b2 = (1 + S\u2081) \u00d7 (1 + F\u2081,\u2082)   \u21d2   F = [((1 + S\u2082)\u00b2 \u00f7 (1 + S\u2081)) \u2212 1]"
          ]
        }
      ]
    },
    {
      "chapterNumber": 21,
      "moduleNumber": 3,
      "moduleTitle": "Module 3: Interest Rate Derivatives",
      "title": "Exchange Traded Interest Rate Options",
      "weightageMarks": 6,
      "subchapters": [
        {
          "code": "21.1",
          "subchapterNumber": 1,
          "title": "Basics of Options",
          "pageRange": "Pages 554\u2013555",
          "videoUrl": "/videos/nism-vd/ch21_sub21_1.mp4",
          "durationSeconds": 61,
          "subTopics": [],
          "keyPoints": [
            "As seen in earlier section, forward/futures contract is a commitment to buy/sell the underlying and has a linear payoff, which indicates unlimited losses and profits.",
            "Some market participants desired to ride upside and restrict the losses.",
            "Accordingly, options emerged as a financial instrument, which restricted the losses with a provision of unlimited profits on buy or sell of underlying asset.",
            "An Option is a contract that gives the option buyer right, but not an obligation, to buy or sell the underlying asset on or before a specified date/day, at a pre-determined price.",
            "In above example the same is set as Rs.10,00,000."
          ],
          "formulas": []
        },
        {
          "code": "21.2",
          "subchapterNumber": 2,
          "title": "Difference between futures and options",
          "pageRange": "Pages 555\u2013556",
          "videoUrl": "/videos/nism-vd/ch21_sub21_2.mp4",
          "durationSeconds": 65,
          "subTopics": [],
          "keyPoints": [
            "The difference between two contracts is that in futures both the parties are under right as well as obligation to buy or sell and therefore face similar risk.",
            "Where as in options, the buyer has only rights and no obligation and therefore he faces only the risk of premium paid.",
            "On the other hand, option seller is under obligation to buy or sell (depending on whether put option is sold or a call option is sold, respectively) and therefore faces unlimited risk.",
            "The call option buyer would exercise the option, only if the price of underlying asset is higher than the strike price.",
            "Similarly, the put option buyer would exercise the option, only if the price of the underlying asset is less than the strike price."
          ],
          "formulas": []
        },
        {
          "code": "21.3",
          "subchapterNumber": 3,
          "title": "Style of options",
          "pageRange": "Page 556",
          "videoUrl": "/videos/nism-vd/ch21_sub21_3.mp4",
          "durationSeconds": 75,
          "subTopics": [],
          "keyPoints": [
            "In options trading, \"to exercise\" means to put into effect the right to buy or sell the underlying security that is specified in the options contract.",
            "Before exercising an option, it is important to consider what type of option you have and whether you can exercise it.",
            "Based on when the buyer is allowed to exercise the option, Options are classified into two types: \u2022 European options: European options can be exercised by the buyer of the option only on the expiration date.",
            "American options offer more flexibility to option buyer as they can be exercised on any trading day prior to their expiration.",
            "The contract for a B ermudan-style option denotes specific days before expiration on which the trader can exercise his option."
          ],
          "formulas": [
            "ITM Call: Strike < Spot  |  ATM: Strike = Spot  |  OTM Call: Strike > Spot (Reversed for Put Options)"
          ]
        },
        {
          "code": "21.4",
          "subchapterNumber": 4,
          "title": "Moneyness of an option",
          "pageRange": "Pages 556\u2013557",
          "videoUrl": "/videos/nism-vd/ch21_sub21_4.mp4",
          "durationSeconds": 76,
          "subTopics": [],
          "keyPoints": [
            "The buyer of call option would exercise his right to buy the underlying asset only if the spot price of underlying asset is higher than the strike price at the maturity of the contract.",
            "Similarly, the buyer of a put option would exercise his right to sell the underlying asset only if the spot price of underlying asset is lower than the strike price at the maturity of the contract.",
            "In certain cases, transaction/regulatory charges are applicable at the time of exercise.",
            "Based on these scenarios, moneyness of option can be classified in three types: In the money (ITM) option: An option is said to be in the money, if on exercising it, the option buyer gets a positive cash flow.",
            "Thus, a call option would be in the money, if underlying price is higher than the strike price and similarly a put option would be in the money, if underlying price is lower than the strike price."
          ],
          "formulas": []
        },
        {
          "code": "21.5",
          "subchapterNumber": 5,
          "title": "Basics of Option Pricing and Option Greeks",
          "pageRange": "Pages 557\u2013563",
          "videoUrl": "/videos/nism-vd/ch21_sub21_5.mp4",
          "durationSeconds": 73,
          "subTopics": [
            "Option Value:",
            "Option Pricing Fundamentals",
            "Option Greeks",
            "Put-Call Parity"
          ],
          "keyPoints": [
            "Value: The option value/option premium can be broken in two parts.",
            "Intrinsic value: Option premium, defined in earlier section, consists of two components \u2013 intrinsic value and time value.",
            "For an option, intrinsic value refers to the amount by which option is in the money i.e., the amount an option buyer will realize, before adjusting for premium paid, if he exercises the option instantly.",
            "Therefore, only in-the - money options have intrinsic value whereas at-the - money and out-of - the-money options have zero intrinsic value.",
            "The intrinsic value of an option can never be negative."
          ],
          "formulas": [
            "Option Delta = \u0394 Option Premium \u00f7 \u0394 Underlying Bond/IRF Price   |   Hedge Ratio = 1 \u00f7 Delta"
          ]
        },
        {
          "code": "21.6",
          "subchapterNumber": 6,
          "title": "Option pricing methodology",
          "pageRange": "Pages 563\u2013566",
          "videoUrl": "/videos/nism-vd/ch21_sub21_6.mp4",
          "durationSeconds": 51,
          "subTopics": [
            "The Binomial Pricing Model",
            "The Black & Scholes Model",
            "Black (1976) Model"
          ],
          "keyPoints": [
            "There are various option pricing models which traders use to arrive at the right value of the option.",
            "This is a very accurate model as it is iterative, but also very lengthy and time consuming.",
            "Black & Scholes Model The Black & Scholes model was published in 1973 by Fisher Black and Myron Scholes.",
            "It is one of the most popular, relatively simple and fast modes of calculation.",
            "Unlike the binomial model, it does not rely on calculation by iteration."
          ],
          "formulas": []
        },
        {
          "code": "21.7",
          "subchapterNumber": 7,
          "title": "Implied Volatility (IV)",
          "pageRange": "Pages 566\u2013567",
          "videoUrl": "/videos/nism-vd/ch21_sub21_7.mp4",
          "durationSeconds": 62,
          "subTopics": [],
          "keyPoints": [
            "Different types of volatility are \u2013 Historical Volatility, Forecasted Volatility, and Implied Volatility.",
            "Historical Volatility, in the financial market world, we take the past closing prices of the stock/index/bonds/currency rate and calculate the historical volatility.",
            "Historical volatility is very easy to calculate and helps us with most of the day-to - day requirements \u2013 for instance historical volatility can \u2018somewhat\u2019 be used in the options calculator to get option price.",
            "Forecasted Volatility refers to the act of predicting the volatility over the desired time frame.",
            "There are a few good statistical models available to forecast volatility."
          ],
          "formulas": []
        },
        {
          "code": "21.8",
          "subchapterNumber": 8,
          "title": "Pay off Diagrams for Options",
          "pageRange": "Pages 567\u2013574",
          "videoUrl": "/videos/nism-vd/ch21_sub21_8.mp4",
          "durationSeconds": 49,
          "subTopics": [
            "Short Call",
            "Square-off option positions"
          ],
          "keyPoints": [
            "Long on Option Buyer of an option is said to be \u201clong on option\u201d.",
            "As described above, he/she would have a right and no obligation with regard to buying / selling the underlying asset in the contract.",
            "When you are long on option contract: \u2022 You have the right to exercise that option.",
            "Short on Option Seller of an option is said to be \u201cshort on option\u201d.",
            "When you are short (i.e., the writer of) an option contract: \u2022 Your maximum profit is the premium received."
          ],
          "formulas": []
        },
        {
          "code": "21.9",
          "subchapterNumber": 9,
          "title": "Contract Specification of Exchange Traded Interest Rate Options",
          "pageRange": "Pages 574\u2013575",
          "videoUrl": "/videos/nism-vd/ch21_sub21_9.mp4",
          "durationSeconds": 79,
          "subTopics": [],
          "keyPoints": [
            "RBI vide its notification FMRD.DIRD.12/14.01.011/2016 - 17 dated December 29, 2016, has decided to introduce Interest Rate Options in India.",
            "It has also allowed Exchanges to introduced Interest Rate Options subject to regulatory approval.",
            "Subsequently, RBI has issued Rupee Interest Rate Derivatives (Reserve Bank) Directions, 2019 on June 26, 2019, which has superseded the above direction.",
            "Based on these guidelines and after approval from SEBI, first the Exchanges traded interest rate options were introduced in August 2019 on single Government of India securities.",
            "Contract Specification of Exchange Traded Interest Rate Options are given below: Underlying GOI Dated Securities."
          ],
          "formulas": []
        },
        {
          "code": "21.10",
          "subchapterNumber": 10,
          "title": "Comparison of Exchange Traded IRO and OTC IRO",
          "pageRange": "Pages 575\u2013576",
          "videoUrl": "/videos/nism-vd/ch21_sub21_10.mp4",
          "durationSeconds": 63,
          "subTopics": [],
          "keyPoints": [
            "The difference between Exchange Traded Interest Rate Options contract with OTC Option contract is almost similar to futures and forward contracts.",
            "Exchange traded IRO have some distinct advantages over OTC IRO as they eliminate counterparty risk and offer more liquidity and price transparency.",
            "Terms of contracts Standardized Contract Non-Standardized.",
            "Also, swaptions and structured derivative products Price Discovery Price discovery through free interaction of buyers and sellers on centralized trading platform Mainly through negotiation.",
            "Low, as contracts are tailor made catering to the needs of the parties involved."
          ],
          "formulas": []
        },
        {
          "code": "21.11",
          "subchapterNumber": 11,
          "title": "Market Indicators",
          "pageRange": "Pages 576\u2013580",
          "videoUrl": "/videos/nism-vd/ch21_sub21_11.mp4",
          "durationSeconds": 58,
          "subTopics": [
            "Open Interest:",
            "Put Call Ratio (PCR)"
          ],
          "keyPoints": [
            "Interest: Total Number of options or futures contracts that are NOT closed in a particular trading cycle Key indicator of market participation and liquidity.",
            "High PCR indicates bearishness and Low PCR indicates bullishness.",
            "It is calculated either Put Open Interest/Call Open interest OR Put Trading Volume/Call Trading Volume A PCR above 1 indicates that the put volume has exceeded the call volume.",
            "A PCR below 1 indicates that the call volume exceeds the put volume.",
            "Nonetheless, it must be noted that a PCR of 1 is not a reliable point to measure market sentiment."
          ],
          "formulas": []
        }
      ]
    },
    {
      "chapterNumber": 22,
      "moduleNumber": 3,
      "moduleTitle": "Module 3: Interest Rate Derivatives",
      "title": "Strategies Using Exchange Traded Interest Rate Derivatives",
      "weightageMarks": 6,
      "subchapters": [
        {
          "code": "22.1",
          "subchapterNumber": 1,
          "title": "Market participants",
          "pageRange": "Pages 580\u2013582",
          "videoUrl": "/videos/nism-vd/ch22_sub22_1.mp4",
          "durationSeconds": 74,
          "subTopics": [],
          "keyPoints": [
            "The uses of Exchange Traded Interest Rate Derivatives (ETIRD) market could be better understood by first understanding different type of market participants and their objectives.",
            "These types of participants have a real exposure to interest rate risk on account of their underlying business and their objective is to remove the interest rate risk using Exchange Traded Interest Rate Derivatives.",
            "Interest rate risk exists in an interest-bearing asset, such as a loan or a bond, due to the possibility of a change in the asset's value resulting from the variability of interest rates.",
            "Since interest rates and bond prices are inversely related, the risk associated with a rise in interest rates causes bond prices to fall, and vice versa.",
            "Bond investors, specifically those who invest in lo ng-term fixed-rate bonds, are more directly susceptible to interest rate risk."
          ],
          "formulas": []
        },
        {
          "code": "22.2",
          "subchapterNumber": 2,
          "title": "Hedging through Exchange Traded Interest Rate Derivatives",
          "pageRange": "Pages 582\u2013588",
          "videoUrl": "/videos/nism-vd/ch22_sub22_2.mp4",
          "durationSeconds": 85,
          "subTopics": [
            "Short Hedge",
            "Portfolio Based Hedging:",
            "Hedging Future Borrowing",
            "Long Hedge"
          ],
          "keyPoints": [
            "For hedging and/or trading, we must decide three parameters: (1) instrument; (2) market size; and (3) Contract Month.",
            "Instrument (i.e., T Bill or GOI Bond futures/options) will depend on the tenor of interest rate we want to trade.",
            "T-Bills price is determined by short-term rate of three months (because the underlying has a maturity of 91 days) and GOI Bond price is mainly determined by long term rate (assuming underlying is a 10Y bond).",
            "Market side (i.e., buy or sell futures contract) will depend on our expectation about the direction of rate change in future/option and underlying instrument.",
            "In case of hedging, market side will depend on what kind of risk participant have and what kind of derivatives product participant using for hedging the interest rate risk."
          ],
          "formulas": [
            "Hedge Ratio (Number of IRF Lots) = (Portfolio Market Value \u00d7 Modified Duration) \u00f7 (Futures Price \u00d7 CTD Duration \u00d7 Lot Size)"
          ]
        },
        {
          "code": "22.3",
          "subchapterNumber": 3,
          "title": "Option Trading Strategies",
          "pageRange": "Pages 588\u2013605",
          "videoUrl": "/videos/nism-vd/ch22_sub22_3.mp4",
          "durationSeconds": 58,
          "subTopics": [
            "Option Spreads",
            "Bullish Vertical Spread using Calls",
            "Bullish Vertical Spread using Puts",
            "Bearish Vertical Spread using Calls"
          ],
          "keyPoints": [
            "Having understood the risk / return profiles for vanilla call / put options in earlier chapter, now we turn to using these products to our advantage \u2013 called option strategies.",
            "The only limiting factor for strategies is the thought of the trader / strategy designer.",
            "As long as the trader can think of innovative combinations of various options, newer strategies will keep coming to the market.",
            "Exotic products (or \u2018exotics\u2019) are nothing but a combination of different derivative products.",
            "Spreads Spreads involve combining options on the same underlying and of same type (call/ put) but with different strikes and maturities."
          ],
          "formulas": []
        },
        {
          "code": "22.4",
          "subchapterNumber": 4,
          "title": "Use of Interest Rate Derivatives for Speculative Transaction",
          "pageRange": "Pages 605\u2013606",
          "videoUrl": "/videos/nism-vd/ch22_sub22_4.mp4",
          "durationSeconds": 60,
          "subTopics": [
            "View Based Trading-Long Position in Bond:",
            "View Based Trading-Short Position in Bond",
            "Changing the duration of the portfolio"
          ],
          "keyPoints": [
            "In the earlier sections we have seen use of interest rate derivatives for hedging an actual interest rate exposure.",
            "As explained earlier, speculators take a view on the market with an objective to profit from it.",
            "Based Trading-Long Position in Bond: A trader has a view that interest rate/yield will decrease in near futures, so bond prices will go up.",
            "Trader can either buy bond or take long position in bond future.",
            "In above case if view of the speculator is not right, he will incur loss multiple times compared to underlying bond also speculator will not earn any accrued interest for long position in interest rate futures."
          ],
          "formulas": []
        },
        {
          "code": "22.5",
          "subchapterNumber": 5,
          "title": "Use of Interest Rate Derivatives by Arbitragers",
          "pageRange": "Pages 606\u2013609",
          "videoUrl": "/videos/nism-vd/ch22_sub22_5.mp4",
          "durationSeconds": 61,
          "subTopics": [
            "Regular Arbitrage with Single Bond Interest Rate Futures",
            "Reverse Arbitrage with Single Bond Interest Rate Futures",
            "Creating Synthetic Securities for Yield Enhancement"
          ],
          "keyPoints": [
            "As mentioned earlier, Arbitragers look for mispricing in the market and execute simultaneous buy and sell to capture the mispricing and make profit.",
            "Arbitrage with Single Bond Interest Rate Futures In this strategy, arbitrageur buy bond in underlying market and sell futures of same bond.",
            "This strategy is generally possible when futures price is more than the theoretical future price.",
            "Example: Strategy: Buy GOI bond in underlying and sell GOI bond Futures.",
            "Example: Strategy: Sell GOI bond in underlying and buy GOI bond Futures and lend money in repo market (against the same GOI bond to make delivery in underlying market)."
          ],
          "formulas": []
        },
        {
          "code": "22.6",
          "subchapterNumber": 6,
          "title": "Trading spreads using ETIRD",
          "pageRange": "Pages 609\u2013610",
          "videoUrl": "/videos/nism-vd/ch22_sub22_6.mp4",
          "durationSeconds": 52,
          "subTopics": [],
          "keyPoints": [
            "Spread refers to difference in prices of two futures / option contracts.",
            "A good understanding of spread relation in terms of contract spread is essential to earn profit.",
            "Considerable knowledge of a particular bond is also necessary to enable the trader to use spread trading strategy.",
            "Calendar Spread: A calendar spread is a contract where a trader buys/sells a particular month contract (Futures or Options) and sells/buys (take an opposite position) of the same contract of a different month.",
            "Both have the same underlying but different maturities."
          ],
          "formulas": []
        },
        {
          "code": "22.7",
          "subchapterNumber": 7,
          "title": "Limitation of Interest Rate Derivatives for Hedgers",
          "pageRange": "Page 610",
          "videoUrl": "/videos/nism-vd/ch22_sub22_7.mp4",
          "durationSeconds": 57,
          "subTopics": [],
          "keyPoints": [
            "Exchange traded interest rate derivatives contracts are standard contracts which are mainly settled in cash i.e., without delivery of securities.",
            "This may lead to imperfect hedging and have certain basis risk for Hedgers.",
            "For example, GOI single bond derivatives contract expires on the last Thursday day of contract month.",
            "If the exposure to be hedged has maturity of some other day in the month, there will be mismatch in the maturity and leads to imperfect hedging.",
            "The movement in underlying instrument of ETIRD and portfolio of participant may not be identical which leads to imperfect hedge."
          ],
          "formulas": []
        }
      ]
    }
  ]
};
